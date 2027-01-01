import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { app } from 'electron'
import { IpcChannels } from '@shared/ipc-channels'
import { APP_RELEASE_REPO, LWE_RELEASE_REPO } from '@shared/constants'
import { compareVersions, isNewerVersion, parseVersion } from '@shared/updates'
import type {
  AppInstallKind,
  AppUpdateProgress,
  AvailableUpdate,
  EngineInstallKind,
  ReleaseChoice,
  UpdateChecks,
  UpdateStatus,
  UpdateTarget
} from '@shared/types'
import { isFlatpak } from '../utils/flatpak'
import { resolveLinks } from '../utils/fsutil'
import { download, fetchLatestRelease, fetchReleaseByTag, fetchReleases, isVersionTag, verifyAsset, type GithubRelease } from '../utils/github'
import { owningPackage, packageVersion } from '../utils/packages'
import { isCommandAvailable, runningAppImage } from '../utils/platform'
import { runElevated } from '../utils/elevate'
import { restartArgs } from '../utils/launchIntent'
import { relaunchApp } from '../utils/relaunch'
import { getDismissedUpdates, getUpdateChecks, setDismissedUpdates, setUpdateChecks } from './config.service'
import { getLweStatus } from './lwe-binary'
import { getMainWindow, sendToRenderer } from '../utils/notifyWindow'

const FIRST_CHECK_DELAY_MS = 15_000
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000
const TICK_MS = 30 * 60 * 1000

let appInstall: AppInstallKind | undefined
let appRelease: GithubRelease | null = null
let engineRelease: GithubRelease | null = null
let checking = false
let askedMeanwhile: { manual: boolean } | null = null
let snoozed: Partial<Record<UpdateTarget, string>> = {}
let checkedAt: number | null = null
let checked: UpdateChecks = { app: false, engine: false }
let engineCheckedAt = 0
let lastError: string | null = null
let appProgress: AppUpdateProgress | null = null
let installingVersion: string | undefined
let engine: { install: EngineInstallKind | null; managedBy?: string; version: string | null; update: AvailableUpdate | null } | null = null

function detectAppInstall(): AppInstallKind {
  if (isFlatpak()) return 'flatpak'
  if (runningAppImage()) return 'appimage'
  if (!app.isPackaged) return 'source'
  const pkg = owningPackage(process.execPath)
  if (pkg?.manager === 'dpkg') return 'deb'
  return pkg?.manager ?? 'unknown'
}

function releaseInfo(release: GithubRelease, current: string | null): AvailableUpdate {
  return {
    version: release.tag_name,
    current,
    notes: release.body ?? '',
    url: release.html_url,
    publishedAt: release.published_at
  }
}

function appUpdate(): AvailableUpdate | null {
  if (!appRelease || !isNewerVersion(appRelease.tag_name, app.getVersion())) return null
  return releaseInfo(appRelease, app.getVersion())
}

function nixVersion(real: string): string | undefined {
  return /^\/nix\/store\/[^/]*?-(\d+(?:\.\d+)+)\//.exec(real)?.[1]
}

/** Unversioned engines are outdated when the binary is older than the release */
function evaluateEngine(): void {
  const status = getLweStatus()
  if (!status.installed || !status.path) {
    engine = { install: null, version: null, update: null }
    return
  }
  if (isFlatpak()) {
    engine = { install: 'bundled', version: null, update: null }
    return
  }

  let install: EngineInstallKind = 'build'
  let version: string | null = status.version ?? null
  let managedBy: string | undefined
  const real = resolveLinks(status.path)

  if (status.version) {
    install = 'prebuilt'
  } else if (status.managedBy) {
    install = 'package'
    managedBy = status.managedBy
    const pkg = owningPackage(real)
    const pkgVersion = real.startsWith('/nix/store/') ? nixVersion(real) : pkg && packageVersion(pkg)
    version = pkgVersion && parseVersion(pkgVersion) ? pkgVersion : null
  }

  let update: AvailableUpdate | null = null
  if (engineRelease) {
    if (version) {
      if (isNewerVersion(engineRelease.tag_name, version)) update = releaseInfo(engineRelease, version)
    } else {
      let builtAt = 0
      try { builtAt = fs.statSync(real).mtimeMs } catch { }
      if (builtAt < Date.parse(engineRelease.published_at)) update = releaseInfo(engineRelease, null)
    }
  }
  engine = { install, managedBy, version, update }
}

export function getUpdateStatus(): UpdateStatus {
  appInstall ??= detectAppInstall()
  if (!engine) evaluateEngine()
  const { install, managedBy, version, update } = engine!
  return {
    checks: getUpdateChecks(),
    checking,
    checkedAt,
    checked,
    error: lastError,
    appVersion: app.getVersion(),
    appInstall,
    app: appUpdate(),
    appProgress,
    engineInstall: install,
    ...(managedBy ? { engineManagedBy: managedBy } : {}),
    engineVersion: version,
    engine: update,
    dismissed: getDismissedUpdates(),
    snoozed
  }
}

function push(): void {
  if (getMainWindow()) sendToRenderer(IpcChannels.EVENT_UPDATE_STATUS, getUpdateStatus())
}

export async function checkForUpdates(manual = false): Promise<UpdateStatus> {
  const checks: UpdateChecks | null = manual ? { app: true, engine: true } : getUpdateChecks()
  if (!checks) return getUpdateStatus()
  if (checking) {
    askedMeanwhile = { manual: manual || !!askedMeanwhile?.manual }
    return getUpdateStatus()
  }
  checking = true
  lastError = null
  push()
  const errors: string[] = []
  const done: UpdateChecks = { app: false, engine: false }
  const latest = async (target: UpdateTarget, repo: string, known: GithubRelease | null): Promise<GithubRelease | null> => {
    try {
      const release = await fetchLatestRelease(repo)
      done[target] = true
      return release
    } catch (err) {
      errors.push((err as Error).message)
      return known
    }
  }
  try {
    appRelease = checks.app ? await latest('app', APP_RELEASE_REPO, appRelease) : null
    engineRelease = checks.engine && !isFlatpak() ? await latest('engine', LWE_RELEASE_REPO, engineRelease) : null
    evaluateEngine()
    // a failed one is tried again at the next tick, the first can come before the network is up
    if (errors.length === 0) checkedAt = Date.now()
    checked = done
    if (done.engine) engineCheckedAt = Date.now()
  } finally {
    checking = false
    lastError = errors.length > 0 ? errors.join(' ') : null
    push()
  }
  const next = askedMeanwhile
  askedMeanwhile = null
  return next ? checkForUpdates(next.manual) : getUpdateStatus()
}

/** latest: the release an install looked up at askedAt, a check that ran during the install knows better */
export function refreshEngineUpdate(latest?: GithubRelease, askedAt = Date.now()): void {
  if (latest && (!engineRelease || askedAt >= engineCheckedAt)) {
    engineRelease = latest
    checked = { ...checked, engine: true }
    engineCheckedAt = askedAt
  }
  evaluateEngine()
  push()
}

export function setUpdateChecksAndCheck(checks: UpdateChecks): UpdateStatus {
  setUpdateChecks(checks)
  void checkForUpdates()
  return getUpdateStatus()
}

export function checkNow(): Promise<UpdateStatus> {
  snoozed = {}
  setDismissedUpdates({})
  return checkForUpdates(true)
}

/** forever: kept in the config, otherwise hidden until the app starts again */
export function dismissUpdate(target: UpdateTarget, version: string, forever: boolean): UpdateStatus {
  if (forever) setDismissedUpdates({ ...getDismissedUpdates(), [target]: version })
  else snoozed = { ...snoozed, [target]: version }
  push()
  return getUpdateStatus()
}

function setAppProgress(progress: AppUpdateProgress | null): void {
  appProgress = progress && installingVersion ? { ...progress, version: installingVersion } : progress
  push()
}

async function installAppImage(release: GithubRelease, target: string): Promise<void> {
  const asset = release.assets.find((a) => a.name.endsWith('.AppImage'))
  if (!asset) throw new Error(`Release ${release.tag_name} has no AppImage.`)
  // next to the old file so the rename stays on one filesystem
  const staged = `${target}.download`
  try {
    await download(asset.browser_download_url, staged, asset.size, (fraction) => {
      setAppProgress({ stage: 'downloading', percentage: Math.round(fraction * 90) })
    })
    setAppProgress({ stage: 'installing', percentage: 92 })
    await verifyAsset(staged, asset)
    fs.chmodSync(staged, 0o755)
    fs.renameSync(staged, target)
  } finally {
    fs.rmSync(staged, { force: true })
  }
}

async function installDeb(release: GithubRelease): Promise<void> {
  const asset = release.assets.find((a) => a.name.endsWith('_amd64.deb')) ?? release.assets.find((a) => a.name.endsWith('.deb'))
  if (!asset) throw new Error(`Release ${release.tag_name} has no .deb package.`)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'we-manager-update-'))
  const file = path.join(dir, asset.name)
  try {
    await download(asset.browser_download_url, file, asset.size, (fraction) => {
      setAppProgress({ stage: 'downloading', percentage: Math.round(fraction * 80) })
    })
    await verifyAsset(file, asset)
    setAppProgress({ stage: 'installing', percentage: 85 })
    // apt refuses to go back to an older version unless told to, but only for a deliberate downgrade. The installed
    // package can be newer than the running app (updated, not restarted yet), so it is the one to compare against
    const installed = packageVersion({ manager: 'dpkg', name: 'we-manager' }) ?? app.getVersion()
    const downgrade = (compareVersions(release.tag_name, installed) ?? 0) < 0
    // dpkg alone wouldn't resolve new dependencies
    const command = isCommandAvailable('apt-get')
      ? ['apt-get', 'install', '-y', ...(downgrade ? ['--allow-downgrades'] : []), file]
      : ['dpkg', '-i', file]
    try {
      await runElevated(command)
    } catch (err) {
      const code = (err as { code?: number }).code
      // pkexec: 126 = the password dialog was dismissed, 127 = not authorized
      if (code === 126 || code === 127) throw new Error('The installation was not authorized.', { cause: err })
      throw err
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

function hasAppAsset(release: GithubRelease): boolean {
  appInstall ??= detectAppInstall()
  const suffix = appInstall === 'deb' ? '.deb' : '.AppImage'
  return release.assets.some((a) => a.name.endsWith(suffix))
}

/** usable: the engine's check for an asset that fits this system, the app's follows from how it was installed */
export async function listVersions(target: UpdateTarget, usable?: (release: GithubRelease) => boolean): Promise<ReleaseChoice[]> {
  const releases = await fetchReleases(target === 'app' ? APP_RELEASE_REPO : LWE_RELEASE_REPO)
  const fits = target === 'app' ? hasAppAsset : usable
  return releases
    .filter((r) => !fits || fits(r))
    .map((r) => ({ tag: r.tag_name, publishedAt: r.published_at, prerelease: r.prerelease === true }))
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
}

export async function installAppUpdate(tag?: string): Promise<UpdateStatus> {
  if (appProgress?.stage === 'downloading' || appProgress?.stage === 'installing') return getUpdateStatus()
  if (tag !== undefined && (typeof tag !== 'string' || !isVersionTag(tag))) {
    installingVersion = undefined
    setAppProgress({ stage: 'error', percentage: 0, message: `${String(tag)} is not a version of WE Manager.` })
    return getUpdateStatus()
  }
  if (!tag && !appUpdate()) return getUpdateStatus()
  appInstall ??= detectAppInstall()
  installingVersion = tag ?? appRelease?.tag_name
  setAppProgress({ stage: 'downloading', percentage: 0 })
  try {
    const release = tag ? await fetchReleaseByTag(APP_RELEASE_REPO, tag) : appRelease
    if (!release) throw new Error(`${APP_RELEASE_REPO} has no ${tag} release.`)
    const appImage = runningAppImage()
    if (appInstall === 'appimage' && appImage) {
      await installAppImage(release, appImage)
    } else if (appInstall === 'deb') {
      await installDeb(release)
    } else {
      throw new Error(`A ${appInstall} install updates outside WE Manager.`)
    }
    setAppProgress({ stage: 'ready', percentage: 100 })
  } catch (err) {
    setAppProgress({ stage: 'error', percentage: 0, message: (err as Error).message })
  }
  return getUpdateStatus()
}

export function restartApp(): void {
  relaunchApp(restartArgs(process.argv.slice(1)))
}

function checkDue(): boolean {
  const checks = getUpdateChecks()
  return !!checks && (checks.app || checks.engine) && (checkedAt === null || Date.now() - checkedAt >= CHECK_INTERVAL_MS)
}

/** With the automatic check off nothing looks again, "up to date" would stand until the app restarts */
function forgetOldEngineCheck(): void {
  if (!checked.engine || getUpdateChecks()?.engine || Date.now() - engineCheckedAt < CHECK_INTERVAL_MS) return
  checked = { ...checked, engine: false }
  push()
}

export function initUpdates(): void {
  const tick = (): void => {
    forgetOldEngineCheck()
    if (checkDue()) void checkForUpdates()
  }
  setTimeout(tick, FIRST_CHECK_DELAY_MS)
  setInterval(tick, TICK_MS)
}
