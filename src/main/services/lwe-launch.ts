import { spawn } from 'child_process'
import * as fs from 'fs'
import type { ScreenTarget } from '@shared/types'
import { flatpakInstanceId, hostPidOf, isFlatpak } from '../utils/flatpak'
import { getFreshProcessOnPathChange } from './config.service'
import { setTimeout as sleep } from 'timers/promises'
import { ALL_SCREENS, type LweLaunchOptions, buildLweArgs } from './lwe-args'
import { buildLweEnvVars, getLweBinaryPath, getLweStatus } from './lwe-binary'
import { supports, supportsInputFile } from './lwe-features'
import {
  CRASH_SIGNALS,
  HISTORY_LINES_KEPT,
  LOG_LINES_KEPT,
  type LweInstance,
  controlFileFor,
  coveredScreens,
  emitExit,
  inputFileFor,
  instances,
  isListening,
  liveInstance,
  liveInstances,
  noteEngineRenderer,
  notifyLaunched,
  persistInstances,
  stopLwe,
  waitForExit
} from './lwe-instances'
import { canHotswapExisting, hotswapLweSettings, hotswapOptionsFor, launchKey } from './lwe-hotswap'

let launchesBlocked = false

/** The app is quitting: an engine that starts now would outlive the shutdown kill */
export function blockLaunches(): void {
  launchesBlocked = true
}

/** An all-screens engine and per-screen ones would overlap, and so would groups and the screens they cover */
async function stopOverlappingEngines(screen: ScreenTarget, options: LweLaunchOptions): Promise<void> {
  const covers = options.span ?? [screen]
  const overlapping = liveInstances().filter(
    (inst) =>
      (screen === ALL_SCREENS) !== (inst.screen === ALL_SCREENS) ||
      (inst.screen !== screen && coveredScreens(inst).some((s) => covers.includes(s)))
  )
  await Promise.all(overlapping.map((inst) => stopLwe(inst.screen)))
}

async function hotswapRunningEngine(
  screen: ScreenTarget,
  wallpaperPath: string,
  options: LweLaunchOptions,
  key: string
): Promise<boolean> {
  const existing = liveInstance(screen)
  const canHotswap = canHotswapExisting(
    existing,
    options,
    key,
    wallpaperPath,
    liveInstances().length,
    getFreshProcessOnPathChange()
  )
  // an engine still loading has nothing on screen to keep, it is replaced rather than waited for
  if (!canHotswap || !isListening(existing!, 'SIGUSR1')) return false
  return hotswapLweSettings(hotswapOptionsFor(wallpaperPath, options), { screens: [screen] })
}

function dropInstance(screen: ScreenTarget, inst: LweInstance): void {
  if (instances.get(screen) !== inst) return
  instances.delete(screen)
  persistInstances()
}

function recordInstance(inst: LweInstance): void {
  const { child, screen } = inst
  if (!child || child.pid === undefined) return
  instances.set(screen, inst)
  persistInstances()
  if (isFlatpak()) {
    void hostPidOf(child.pid).then((hostPid) => {
      if (hostPid === undefined || instances.get(screen) !== inst) return
      inst.hostPid = hostPid
      persistInstances()
    })
  }
}

function collectEngineOutput(inst: LweInstance, stream: 'stdout' | 'stderr') {
  return (chunk: Buffer): void => {
    const msg = chunk.toString('utf8').trim()
    if (!msg) return
    console.log(`[LWE ${stream}]`, msg)
    inst.log.push(...msg.split('\n'))
    if (inst.log.length > LOG_LINES_KEPT) inst.log.splice(0, inst.log.length - LOG_LINES_KEPT)
    const renderer = /OpenGL renderer: (.+)/.exec(msg)
    if (renderer) noteEngineRenderer(renderer[1])
    inst.history.push(...msg.split('\n'))
    if (inst.history.length > HISTORY_LINES_KEPT) inst.history.splice(0, inst.history.length - HISTORY_LINES_KEPT)
  }
}

function spawnEngine(
  spawnArgs: string[],
  fields: Pick<LweInstance, 'screen' | 'wallpaperPath' | 'launchKey' | 'split' | 'span' | 'controlFile' | 'pauseFile'>
): LweInstance {
  const child = spawn('env', spawnArgs, {
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true
  })
  const inst: LweInstance = {
    ...fields,
    pid: child.pid ?? -1,
    child,
    startedAt: Date.now(),
    swappedAt: null,
    stopping: false,
    log: [],
    history: [],
    paused: false,
    sandbox: flatpakInstanceId() ?? null,
    hostPid: null
  }
  recordInstance(inst)
  child.stdout?.on('data', collectEngineOutput(inst, 'stdout'))
  child.stderr?.on('data', collectEngineOutput(inst, 'stderr'))
  return inst
}

const isCrash = (code: number | null, signal: NodeJS.Signals | null): boolean =>
  (signal !== null && CRASH_SIGNALS.has(signal)) || (code !== null && code !== 0)

/** Resolves once the engine has run for 2s (or exited cleanly), rejects when it crashes or fails to start */
function waitForEngineStart(inst: LweInstance, options: LweLaunchOptions): Promise<void> {
  const child = inst.child!
  const screen = inst.screen
  return new Promise((resolve, reject) => {
    let settled = false
    const settleOnce = (finish: () => void): void => {
      if (settled) return
      settled = true
      finish()
    }

    child.on('exit', (code, signal) => {
      // the old process's exit can arrive after its replacement registered
      const current = instances.get(screen) === inst
      dropInstance(screen, inst)

      const crashed = isCrash(code, signal)
      const description = signal ? `killed by ${signal}` : `exit code ${code}`
      settleOnce(() => {
        if (!crashed) return resolve()
        const msg = inst.log.length ? inst.log.slice(-3).join('\n') : description
        reject(new Error(`linux-wallpaperengine failed: ${msg}`))
      })

      if (current && !inst.stopping) emitExit(inst, crashed, description)
    })

    child.on('error', (err) => {
      dropInstance(screen, inst)
      settleOnce(() => { reject(err) })
    })

    child.unref()

    setTimeout(() => {
      if (settled || instances.get(screen) !== inst || child.exitCode !== null) return
      settleOnce(() => {
        notifyLaunched()
        if (options.xrayMode && options.xrayMode !== 'normal') {
          void hotswapLweSettings({ xray: options.xrayMode }, { screens: [screen] })
        }
        resolve()
      })
    }, 2000)
  })
}

/** Hotswaps the engine on the screen when possible, else restarts it. Resolves once it survived 2s */
export async function launchLweAsync(wallpaperPath: string, options: LweLaunchOptions = {}): Promise<void> {
  if (launchesBlocked) throw new Error('WE Manager is quitting')
  const screen = options.screen ?? ALL_SCREENS
  const key = launchKey(options)

  await stopOverlappingEngines(screen, options)
  if (await hotswapRunningEngine(screen, wallpaperPath, options, key)) return

  await stopLwe(screen)
  if (launchesBlocked) throw new Error('WE Manager is quitting')

  const binaryPath = getLweBinaryPath()
  const controlFile = supports('controlFile') ? controlFileFor(screen) : null
  const inputFile = supportsInputFile() ? inputFileFor(screen) : null
  const pauseFile = controlFile && supports('pauseFile') ? `${controlFile}.pause` : null
  // the new engine must not start with its predecessor's state
  if (pauseFile) fs.rmSync(pauseFile, { force: true })
  const lweArgs = [
    ...(controlFile ? ['--control-file', controlFile] : []),
    ...(inputFile ? ['--input-file', inputFile] : []),
    ...(pauseFile ? ['--pause-file', pauseFile] : []),
    ...buildLweArgs(wallpaperPath, options)
  ]
  const envVars = buildLweEnvVars()

  // spawn's env option can lose vars with detached
  const spawnArgs = [...envVars, binaryPath, ...lweArgs]
  console.log('[LWE] Binary:', binaryPath)
  console.log('[LWE] Args:', lweArgs.join(' '))
  console.log('[LWE] Env:', envVars.join(' '))

  const inst = spawnEngine(spawnArgs, {
    screen,
    wallpaperPath,
    launchKey: key,
    split: !!options.split,
    span: options.span && options.span.length > 1 ? options.span : null,
    controlFile,
    pauseFile
  })
  return waitForEngineStart(inst, options)
}

const SCREENSHOT_TIMEOUT_MS = 45_000

export async function captureLweScreenshot(
  wallpaperPath: string,
  options: LweLaunchOptions,
  outPath: string,
  size = { width: 1280, height: 720 }
): Promise<void> {
  if (!getLweStatus().installed) throw new Error('linux-wallpaperengine is not installed.')
  fs.rmSync(outPath, { force: true })

  const args = buildLweArgs(
    wallpaperPath,
    {
      ...options,
      fps: 60,
      volume: 0,
      engineFlags: { ...options.engineFlags, silent: true, fullscreenPause: 'off', pauseOnFocus: false, pauseOnMaximized: false, disableMouse: true }
    },
    { window: `0x0x${size.width}x${size.height}`, screenshotPath: outPath, delayFrames: 120 }
  )
  // the window is X11, without an X server render offscreen
  const headless = process.env.DISPLAY ? [] : ['XDG_SESSION_TYPE=headless']
  const child = spawn('env', [...buildLweEnvVars(), ...headless, getLweBinaryPath(), ...args], {
    stdio: ['ignore', 'ignore', 'pipe']
  })
  const stderr: string[] = []
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr.push(chunk.toString('utf8'))
  })

  try {
    const deadline = Date.now() + SCREENSHOT_TIMEOUT_MS
    let lastSize = -1
    while (Date.now() < deadline) {
      await sleep(250)
      if (child.exitCode !== null || child.signalCode !== null) {
        const msg = stderr.join('').trim().split('\n').slice(-3).join('\n')
        throw new Error(`linux-wallpaperengine exited before taking the screenshot${msg ? `: ${msg}` : ''}`)
      }
      // done once the size held still for a poll

      const current = fs.existsSync(outPath) ? fs.statSync(outPath).size : -1
      if (current > 0 && current === lastSize) return
      lastSize = current
    }
    throw new Error('Timed out waiting for the screenshot')
  } finally {
    child.kill('SIGTERM')
    if (child.pid !== undefined) await waitForExit({ pid: child.pid, sandbox: flatpakInstanceId() ?? null, hostPid: null }, 3000)
  }
}
