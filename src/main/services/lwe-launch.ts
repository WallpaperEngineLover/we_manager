import { spawn } from 'child_process'
import * as fs from 'fs'
import type { ScreenTarget } from '@shared/types'
import { flatpakInstanceId, hostPidOf, isFlatpak } from '../utils/flatpak'
import { spawnDetached } from '../utils/spawnDetached'
import { getFreshProcessOnPathChange } from './config.service'
import { setTimeout as sleep } from 'timers/promises'
import { ALL_SCREENS, type LweLaunchOptions, buildLweArgs } from './lwe-args'
import { buildLweEnvVars, getLweBinaryPath, getLweStatus, notePrebuiltCannotStart } from './lwe-binary'
import { EngineCrashError, EngineStartError } from './lwe-errors'
import { supports, supportsInputFile } from './lwe-features'
import {
  CRASH_SIGNALS,
  CRASH_WINDOW_MS,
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
  noteShown,
  notifyLaunched,
  persistInstances,
  stopLwe,
  waitForExit
} from './lwe-instances'
import { canHotswapExisting, hotswapLweSettings, hotswapOptionsFor, launchKey } from './lwe-hotswap'
import { keepNewest } from '../utils/collections'

let launchesBlocked = false

/** The app is quitting: an engine that starts now would outlive the shutdown kill */
export function blockLaunches(): void {
  launchesBlocked = true
}

let launchCount = 0
const latestLaunch = new Map<ScreenTarget, number>()

/** Notes a launch on the screens it covers. The returned check is true once a later one took any of them */
function noteLaunch(screen: ScreenTarget, options: LweLaunchOptions): () => boolean {
  const launch = ++launchCount
  const covers: ScreenTarget[] = options.span ?? [screen]
  for (const s of covers) latestLaunch.set(s, launch)
  return () =>
    [...latestLaunch].some(
      ([s, latest]) => latest > launch && (s === ALL_SCREENS || screen === ALL_SCREENS || covers.includes(s))
    )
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
  if (!canHotswap || existing!.stopping || !isListening(existing!, 'SIGUSR1')) return false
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

// an engine that can't load the next wallpaper goes on with the one it had, a fresh start tells what is wrong with it
function noteFailedSwap(inst: LweInstance): void {
  const { swappedAt } = inst
  if (swappedAt === null || inst.stopping || inst.failedSwap === swappedAt || Date.now() - swappedAt >= CRASH_WINDOW_MS) return
  inst.failedSwap = swappedAt
  emitExit(inst, true, 'the wallpaper switch failed')
}

function collectEngineOutput(inst: LweInstance, stream: 'stdout' | 'stderr') {
  return (chunk: Buffer): void => {
    const msg = chunk.toString('utf8').trim()
    if (!msg) return
    console.log(`[LWE ${stream}]`, msg)
    const lines = msg.split('\n')
    keepNewest(inst.log, lines, LOG_LINES_KEPT)
    keepNewest(inst.history, lines, HISTORY_LINES_KEPT)
    const renderer = /OpenGL renderer: (.+)/.exec(msg)
    if (renderer) noteEngineRenderer(renderer[1])
    if (/First frame drawn on|Hotswapping wallpaper to/.test(msg)) noteShown(inst)
    const failed = /Hotswap failed(?:, invalid wallpaper at (.+)| for screen .+)/.exec(msg)
    // the answer to an earlier switch can come after the next one was sent
    if (failed && (failed[1] ?? inst.wallpaperPath) === inst.wallpaperPath) noteFailedSwap(inst)
  }
}

function spawnEngine(
  spawnArgs: string[],
  fields: Pick<LweInstance, 'screen' | 'wallpaperPath' | 'launchKey' | 'split' | 'span' | 'controlFile' | 'pauseFile'>
): LweInstance {
  const child = spawnDetached('env', spawnArgs, { stdio: ['ignore', 'pipe', 'pipe'] })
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

// what env and the loader end with when the program itself can't start (a missing library), no wallpaper is to blame
const NOT_STARTED = new Set([126, 127])

const isCrash = (code: number | null, signal: NodeJS.Signals | null): boolean =>
  (signal !== null && CRASH_SIGNALS.has(signal)) || (code !== null && code !== 0)

/** Resolves once the engine has run for 2s (or exited cleanly), rejects when it crashes or fails to start */
function waitForEngineStart(inst: LweInstance, options: LweLaunchOptions): Promise<void> {
  const child = inst.child!
  const screen = inst.screen
  return new Promise((resolve, reject) => {
    child.on('exit', (code, signal) => {
      // the old process's exit can arrive after its replacement registered
      const current = instances.get(screen) === inst
      dropInstance(screen, inst)

      const notStarted = NOT_STARTED.has(code ?? 0)
      const crashed = isCrash(code, signal) && !notStarted
      const description = signal ? `killed by ${signal}` : `exit code ${code}`
      const message = `linux-wallpaperengine failed: ${inst.log.length ? inst.log.slice(-3).join('\n') : description}`
      if (notStarted) {
        notePrebuiltCannotStart()
        reject(new EngineStartError(message))
      } else if (crashed) reject(new EngineCrashError(message))
      else resolve()

      if (current && !inst.stopping) emitExit(inst, crashed, description)
    })

    child.on('error', (err) => {
      dropInstance(screen, inst)
      reject(err)
    })

    child.unref()

    setTimeout(() => {
      if (instances.get(screen) !== inst || child.exitCode !== null) return
      notifyLaunched()
      if (options.xrayMode && options.xrayMode !== 'normal') {
        void hotswapLweSettings({ xray: options.xrayMode }, { screens: [screen] })
      }
      resolve()
    }, 2000)
  })
}

/** Hotswaps the engine on the screen when possible, else restarts it. Resolves once it survived 2s, or without a start
 *  when a later launch took the screen */
export async function launchLweAsync(wallpaperPath: string, options: LweLaunchOptions = {}): Promise<void> {
  if (launchesBlocked) throw new Error('WE Manager is quitting')
  const screen = options.screen ?? ALL_SCREENS
  const key = launchKey(options)
  const superseded = noteLaunch(screen, options)

  await stopOverlappingEngines(screen, options)
  if (await hotswapRunningEngine(screen, wallpaperPath, options, key)) return
  // the switch can wait a second for its turn, the engine that is up by now is a later launch's
  if (superseded()) return

  await stopLwe(screen)
  if (launchesBlocked) throw new Error('WE Manager is quitting')
  // stopping takes up to 2.5s, a second engine on the screen would run on untracked
  if (superseded()) return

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
