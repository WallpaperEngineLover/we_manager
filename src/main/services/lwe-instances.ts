import type { ChildProcess } from 'child_process'
import * as fs from 'fs'
import * as path from 'path'
import type { CrashPhase, ScreenTarget } from '@shared/types'
import { runtimeDir } from '../utils/xdg'
import {
  flatpakInstanceId,
  hostCommand,
  hostProcessCommandLine,
  hostProcessCommandLineAsync,
  isFlatpak,
  killHostProcess
} from '../utils/flatpak'
import { LWE_PROCESS_PATTERN, isLweCommandLine } from '../utils/engineProcess'
import { t } from '../i18n'
import { setTimeout as sleep } from 'timers/promises'
import { execFileAsync } from '../utils/exec'
import { instanceDrawingOn } from '../utils/instanceCover'
import { isInsideDir } from '../utils/contained'
import { catchesSignal } from '../utils/signalHandlers'
import { emitter } from '../utils/emitter'
import { ALL_SCREENS } from './lwe-args'
import { supportsInputFile } from './lwe-features'

/** A Flatpak's runtime dir is a fresh tmpfs per run, only the app's own folder in it persists */
export function persistentRuntimeDir(): string {
  const appId = process.env.FLATPAK_ID
  if (!isFlatpak() || !appId) return runtimeDir()
  const dir = path.join(runtimeDir(), 'app', appId)
  return fs.existsSync(dir) ? dir : runtimeDir()
}

export function getControlFilePath(): string {
  return path.join(runtimeDir(), 'lwe-control')
}

function screenFileSuffix(screen: ScreenTarget): string {
  return screen === ALL_SCREENS ? 'all' : screen.replace(/[^A-Za-z0-9._-]/g, '_')
}

/** One hotswap file per engine so engines can't read each other's */
export function controlFileFor(screen: ScreenTarget): string {
  return path.join(persistentRuntimeDir(), `lwe-control-${screenFileSuffix(screen)}`)
}

export function inputFileFor(screen: ScreenTarget): string {
  return path.join(runtimeDir(), `lwe-input-${screenFileSuffix(screen)}`)
}

export function listInputFiles(screens: string[]): { screen: ScreenTarget; path: string }[] {
  if (!supportsInputFile()) return []
  return [ALL_SCREENS, ...screens].map((screen) => ({ screen, path: inputFileFor(screen) }))
}

/** Engines outlive the app, so they are recorded here and adopted after a restart */
function getInstancesFilePath(): string {
  return path.join(persistentRuntimeDir(), 'lwe-instances.json')
}

function getLegacyPidFilePath(): string {
  return path.join(persistentRuntimeDir(), 'lwe-pid')
}

export interface LweInstance {
  screen: ScreenTarget
  pid: number
  child: ChildProcess | null
  wallpaperPath: string
  launchKey: string
  /** wallpaperPath is only the first slot's */
  split: boolean
  span: string[] | null
  startedAt: number
  swappedAt: number | null
  /** The switch (its swappedAt) that the engine said it could not make */
  failedSwap?: number | null
  /** When the wallpaper it shows now started playing, moved on by the time it spent paused */
  shownAt?: number | null
  pausedAt?: number | null
  stopping: boolean
  log: string[]
  history: string[]
  controlFile: string | null
  pauseFile: string | null
  paused: boolean
  /** Flatpak: the run whose sandbox the engine lives in, and its host pid */
  sandbox: string | null
  hostPid: number | null
}

type EngineProcess = Pick<LweInstance, 'pid' | 'sandbox' | 'hostPid'>

export interface LweExitInfo {
  screen: ScreenTarget
  wallpaperPath: string
  split: boolean
  span: string[] | null
  crashed: boolean
  phase: CrashPhase
  description: string
  log: string[]
}

export const instances = new Map<ScreenTarget, LweInstance>()

let instancesLoaded = false

let adoptedPoll: ReturnType<typeof setInterval> | null = null

const exits = emitter<LweExitInfo>()

export const onLweExit = exits.on

export const LOG_LINES_KEPT = 60

export const HISTORY_LINES_KEPT = 5000

let engineRenderer: string | undefined

// a crash this soon after a launch or hotswap is blamed on it
export const CRASH_WINDOW_MS = 20_000

export const CRASH_SIGNALS = new Set(['SIGSEGV', 'SIGABRT', 'SIGBUS', 'SIGFPE', 'SIGILL', 'SIGTRAP'])

const launches = emitter()

export const notifyLaunched = launches.emit

export const onLweLaunched = launches.on

export function noteEngineRenderer(renderer: string): void {
  engineRenderer = renderer
}

const shown = emitter()

export const onLweShown = shown.on

export function noteShown(inst: LweInstance): void {
  inst.shownAt = Date.now()
  shown.emit()
}

/** How long the engine of this screen has been playing the wallpaper, null when it shows another or never said so */
export function playedMs(wallpaperPath: string, screen: ScreenTarget): number | null {
  const inst = instanceCovering(screen)
  if (inst?.wallpaperPath !== wallpaperPath || !inst.shownAt) return null
  // a paused engine still takes a switch, that wallpaper stands at its start until the pause ends
  return Math.max(0, (inst.pausedAt ?? Date.now()) - inst.shownAt)
}

export function persistInstances(): void {
  const entries = [...instances.values()].map((i) => ({
    screen: i.screen,
    pid: i.pid,
    wallpaperPath: i.wallpaperPath,
    launchKey: i.launchKey,
    split: i.split,
    span: i.span,
    startedAt: i.startedAt,
    controlFile: i.controlFile,
    sandbox: i.sandbox,
    hostPid: i.hostPid,
    pauseFile: i.pauseFile,
    paused: i.paused
  }))
  try {
    if (entries.length === 0) fs.rmSync(getInstancesFilePath(), { force: true })
    else fs.writeFileSync(getInstancesFilePath(), JSON.stringify(entries))
    fs.rmSync(getLegacyPidFilePath(), { force: true })
  } catch (err) {
    console.error('[LWE] Failed to write instances file:', err)
  }
}

/** Alive and still a linux-wallpaperengine process, not a recycled pid */
function isLweProcess(pid: number): boolean {
  try {
    process.kill(pid, 0)
  } catch {
    return false
  }

  try {
    const cmdline = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8')
    return isLweCommandLine(cmdline)
  } catch {
    // /proc unreadable, it is alive at least
    return true
  }
}

/** Engines of an earlier Flatpak run live in another pid namespace, only reachable through the host */
export function inOtherSandbox(inst: Pick<LweInstance, 'sandbox'>): boolean {
  return isFlatpak() && inst.sandbox !== (flatpakInstanceId() ?? null)
}

const hostAliveCache = new Map<number, { alive: boolean; at: number }>()

// kept fresh by the adopted-engine poll so status queries rarely wait on flatpak-spawn
const HOST_ALIVE_TTL_MS = 5000

function rememberHostAlive(hostPid: number, cmdline: string | null | undefined): boolean {
  // undefined: the host couldn't be asked
  const alive = cmdline === undefined ? (hostAliveCache.get(hostPid)?.alive ?? true) : !!cmdline && isLweCommandLine(cmdline)
  hostAliveCache.set(hostPid, { alive, at: Date.now() })
  return alive
}

function isEngineAlive(inst: EngineProcess): boolean {
  if (!inOtherSandbox(inst)) return isLweProcess(inst.pid)
  if (inst.hostPid === null) return false
  const cached = hostAliveCache.get(inst.hostPid)
  if (cached) {
    // a stale answer is refreshed in the background instead of blocking the main process
    if (Date.now() - cached.at >= HOST_ALIVE_TTL_MS) void isEngineAliveAsync(inst)
    return cached.alive
  }
  return rememberHostAlive(inst.hostPid, hostProcessCommandLine(inst.hostPid))
}

async function isEngineAliveAsync(inst: EngineProcess): Promise<boolean> {
  if (!inOtherSandbox(inst)) return isLweProcess(inst.pid)
  if (inst.hostPid === null) return false
  return rememberHostAlive(inst.hostPid, await hostProcessCommandLineAsync(inst.hostPid))
}

export function signalEngine(inst: EngineProcess, signal: NodeJS.Signals): void {
  if (!inOtherSandbox(inst)) {
    process.kill(inst.pid, signal)
    return
  }
  if (inst.hostPid === null) throw new Error('engine of an earlier Flatpak run without a known host pid')
  hostAliveCache.delete(inst.hostPid)
  killHostProcess(inst.hostPid, signal)
}

type InstanceEntry = Pick<LweInstance, 'screen' | 'pid' | 'wallpaperPath' | 'launchKey' | 'startedAt'> &
  Partial<Pick<LweInstance, 'split' | 'span' | 'controlFile' | 'pauseFile' | 'paused' | 'sandbox' | 'hostPid'>>

function adopt(entry: InstanceEntry): void {
  const inst: LweInstance = {
    split: false,
    span: null,
    controlFile: null,
    pauseFile: null,
    paused: false,
    sandbox: null,
    hostPid: null,
    ...entry,
    child: null,
    swappedAt: null,
    stopping: false,
    log: [],
    history: []
  }
  if (Number.isInteger(inst.pid) && isEngineAlive(inst)) instances.set(inst.screen, inst)
}

function readInstanceEntries(): InstanceEntry[] {
  try {
    return JSON.parse(fs.readFileSync(getInstancesFilePath(), 'utf8')) as InstanceEntry[]
  } catch {
    return []
  }
}

/** Asks the host about engines of an earlier Flatpak run before they are loaded, so loading doesn't block */
export async function checkEarlierRunEngines(): Promise<void> {
  if (instancesLoaded || !isFlatpak()) return
  await Promise.all(
    readInstanceEntries()
      .map((e) => ({ pid: e.pid, sandbox: e.sandbox ?? null, hostPid: e.hostPid ?? null }))
      .filter((e) => inOtherSandbox(e) && e.hostPid !== null)
      .map((e) => isEngineAliveAsync(e))
  )
}

function loadInstances(): void {
  if (instancesLoaded) return
  instancesLoaded = true

  try {
    for (const entry of readInstanceEntries()) adopt(entry)
  } catch { }

  try {
    const legacyPid = parseInt(fs.readFileSync(getLegacyPidFilePath(), 'utf8').trim(), 10)
    if (!instances.has(ALL_SCREENS)) adopt({ screen: ALL_SCREENS, pid: legacyPid, wallpaperPath: '', launchKey: '', startedAt: Date.now() })
  } catch { }

  persistInstances()
  watchAdoptedInstances()
}

// Node only reports exits of its own children, adopted ones are polled
function watchAdoptedInstances(): void {
  if (adoptedPoll) return
  let polling = false
  adoptedPoll = setInterval(async () => {
    if (polling) return
    polling = true
    let adopted = 0
    try {
      for (const inst of instances.values()) {
        if (inst.child) continue
        adopted++
        if (await isEngineAliveAsync(inst)) continue
        // replaced or stopped while the host was asked
        if (instances.get(inst.screen) !== inst) continue
        instances.delete(inst.screen)
        persistInstances()
        if (!inst.stopping) {
          // no exit status, a crash can't be told from a kill
          emitExit(inst, false, 'exited while the app was not watching it')
        }
      }
    } finally {
      polling = false
    }
    if (adopted === 0 && adoptedPoll) {
      clearInterval(adoptedPoll)
      adoptedPoll = null
    }
  }, 3000)
}

function crashPhase(inst: LweInstance): CrashPhase {
  const now = Date.now()
  if (inst.swappedAt !== null && now - inst.swappedAt < CRASH_WINDOW_MS) return 'hotswap'
  if (now - inst.startedAt < CRASH_WINDOW_MS) return 'launch'
  return 'runtime'
}

export function emitExit(inst: LweInstance, crashed: boolean, description: string): void {
  exits.emit({
    screen: inst.screen,
    wallpaperPath: inst.wallpaperPath,
    split: inst.split,
    span: inst.span,
    crashed,
    phase: crashPhase(inst),
    description,
    log: [...inst.log]
  })
}

export function liveInstance(screen: ScreenTarget): LweInstance | undefined {
  loadInstances()
  const inst = instances.get(screen)
  if (!inst) return undefined
  if (inst.child ? inst.child.exitCode === null && inst.child.signalCode === null : isEngineAlive(inst)) return inst
  // the poll of the adopted ones reports that it left, and only finds what is still listed
  if (!inst.child) return undefined
  instances.delete(screen)
  persistInstances()
  return undefined
}

export function liveInstances(): LweInstance[] {
  loadInstances()
  return [...instances.keys()].map(liveInstance).filter((i): i is LweInstance => !!i)
}

export function instanceCovering(screen: ScreenTarget): LweInstance | undefined {
  return liveInstance(screen) ?? instanceDrawingOn(liveInstances(), screen)
}

export function coveredScreens(inst: Pick<LweInstance, 'screen' | 'span'>): string[] {
  return inst.span ?? [inst.screen]
}

export type RunningInstance = Pick<
  LweInstance,
  'screen' | 'wallpaperPath' | 'split' | 'span' | 'pid' | 'startedAt' | 'swappedAt' | 'hostPid'
>

export function getRunningInstances(): RunningInstance[] {
  return liveInstances().map(({ screen, wallpaperPath, split, span, pid, startedAt, swappedAt, hostPid }) => ({
    screen,
    wallpaperPath,
    split,
    span,
    pid,
    startedAt,
    swappedAt,
    hostPid
  }))
}

export function getEngineRenderer(): string | undefined {
  return engineRenderer
}

export interface EngineHistory {
  screen: ScreenTarget
  wallpaperPath: string
  pid: number
  startedAt: number
  lines: string[]
}

export function getEngineHistory(): EngineHistory[] {
  return liveInstances().map(({ screen, wallpaperPath, pid, startedAt, history }) => ({
    screen,
    wallpaperPath,
    pid,
    startedAt,
    lines: [...history]
  }))
}

export function controlFileReachable(inst: LweInstance): boolean {
  if (!inOtherSandbox(inst)) return true
  const shared = persistentRuntimeDir()
  return !!inst.controlFile && shared !== runtimeDir() && isInsideDir(shared, inst.controlFile)
}

// loading a big wallpaper from a cold disk
const LISTEN_TIMEOUT_MS = 60_000
const LISTEN_POLL_MS = 100

const listenWaits = new WeakMap<LweInstance, Promise<boolean>>()

export const stillRuns = (inst: LweInstance): boolean => !inst.stopping && liveInstance(inst.screen) === inst

// an engine keeps its handlers once installed: /proc is read only until it has them
const listeningFor = new WeakMap<LweInstance, Set<NodeJS.Signals>>()

export function isListening(inst: LweInstance, signal: NodeJS.Signals): boolean {
  if (listeningFor.get(inst)?.has(signal)) return true
  if (!inOtherSandbox(inst) && !catchesSignal(inst.pid, signal)) return false
  listeningFor.set(inst, (listeningFor.get(inst) ?? new Set()).add(signal))
  return true
}

async function pollForHandler(inst: LweInstance): Promise<boolean> {
  const deadline = Date.now() + LISTEN_TIMEOUT_MS
  while (Date.now() < deadline) {
    await sleep(LISTEN_POLL_MS)
    if (!stillRuns(inst)) return false
    if (isListening(inst, 'SIGUSR1')) return true
  }
  return false
}

/**
 * Null when the engine takes hotswap requests. A signal before its handlers exist kills it: current engines install them
 * right after reading their arguments (a request during the load is kept and read once it is built), older ones only
 * once the wallpaper is loaded. The promise resolves when it has them, for the waiters in the order they came
 */
export function untilListening(inst: LweInstance): Promise<boolean> | null {
  let wait = listenWaits.get(inst)
  if (!wait) {
    if (isListening(inst, 'SIGUSR1')) return null
    wait = pollForHandler(inst).finally(() => listenWaits.delete(inst))
    listenWaits.set(inst, wait)
  }
  return wait
}

/** Node has no waitpid() for a process it didn't spawn */
async function pollUntilGone(target: EngineProcess, timeoutMs: number): Promise<boolean> {
  const other = inOtherSandbox(target)
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (other) {
      if (!(await isEngineAliveAsync(target))) return true
    } else {
      try {
        process.kill(target.pid, 0)
      } catch {
        return true
      }
    }
    // every check of another sandbox's engine is a flatpak-spawn round trip
    await sleep(other ? 100 : 25)
  }
  return false
}

/** SIGKILL after the grace period; a replacement would race it for the audio device */
export async function waitForExit(target: EngineProcess, timeoutMs = 2000): Promise<void> {
  if (await pollUntilGone(target, timeoutMs)) return

  try {
    signalEngine(target, 'SIGKILL')
  } catch { }
  await pollUntilGone(target, 500)
}

export async function stopLwe(screen?: ScreenTarget): Promise<void> {
  loadInstances()
  const targets = screen === undefined ? [...instances.values()] : [instances.get(screen) ?? instanceCovering(screen)].filter((i) => !!i)

  await Promise.all(
    targets.map(async (inst) => {
      inst.stopping = true
      try {
        signalEngine(inst, 'SIGTERM')
      } catch { }
      await waitForExit(inst)
      // two stops can wait for one engine, and after the first its successor uses the same files
      const current = instances.get(inst.screen)
      if (current && current !== inst) return
      if (inst.controlFile) fs.rmSync(inst.controlFile, { force: true })
      if (inst.pauseFile) fs.rmSync(inst.pauseFile, { force: true })
      fs.rmSync(inputFileFor(inst.screen), { force: true })
      instances.delete(inst.screen)
    })
  )
  persistInstances()
}

export function isLweRunning(screen?: ScreenTarget): boolean {
  return screen === undefined ? liveInstances().length > 0 : !!instanceCovering(screen)
}

export async function killAllLweProcesses(): Promise<{ ok: boolean; message: string }> {
  loadInstances()
  for (const inst of instances.values()) inst.stopping = true
  instances.clear()
  persistInstances()

  // by the program's own name, not by the name showing up anywhere in a command line (an editor on the repo folder,
  // git, make): the pattern is anchored, so flatpak-spawn's own command line doesn't match either
  const [file, args] = hostCommand('pkill', ['-9', '-f', '-c', LWE_PROCESS_PATTERN])
  try {
    const { stdout } = await execFileAsync(file, args)
    const count = parseInt(stdout.trim(), 10) || 0
    return { ok: true, message: t('lwe.killed', { count }) }
  } catch (err) {
    const code = (err as { code?: number }).code
    // exit 1 = nothing matched
    if (code === 1) {
      return { ok: true, message: t('lwe.noProcesses') }
    }
    return { ok: false, message: t('lwe.killFailed', { error: (err as Error).message }) }
  }
}
