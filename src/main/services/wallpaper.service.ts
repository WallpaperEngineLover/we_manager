import * as os from 'os'
import * as fs from 'fs'
import * as path from 'path'
import { detectDisplayServer, detectDesktopEnv } from '../utils/platform'
import { hostCommand, isHostCommandAvailable } from '../utils/flatpak'
import { fileUri, finderWallpaperArgs, plasmaWallpaperScript } from '../utils/wallpaperScripts'
import {
  playsInEngine,
  type ScreenTarget,
  type TransitionDuration,
  type TransitionMode,
  type WallpaperBackend,
  type WallpaperEnvironment,
  type WallpaperMeta
} from '@shared/types'
import { getLweStatus } from './lwe-binary'
import { launchLweAsync } from './lwe-launch'
import type { LweLaunchOptions } from './lwe-args'
import { ensureDependencyInstalled } from './dependency.service'
import {
  getDefaultFps,
  getGlobalEngineFlags,
  getRecommendedFpsEnabled,
  getRecommendedWebFpsEnabled,
  getDefaultWallpaperVolume
} from './config.service'
import { findWallpaperVideoFile, getVideoFps } from '../utils/video'
import { DEFAULT_ENGINE_VOLUME, IMAGE_EXTENSIONS, RECOMMENDED_WEB_FPS } from '@shared/constants'
import { resolveEngineFlags } from '@shared/engineFlags'
import { needsFreshLaunch } from '@shared/compat'
import { videoSegmentsOf } from '@shared/videoTrim'
import { applyHyprpaper, applySwaybg, applySwww, hasHyprpaper, prefersHyprpaper, swwwCommand } from './static-wallpaper.service'
import { execFileAsync } from '../utils/exec'
import { isDirSync } from '../utils/fsutil'

let envCache: WallpaperEnvironment | null = null

export function invalidateEnvCache(): void {
  envCache = null
}

interface BackendCandidate {
  backend: WallpaperBackend
  available: boolean
  // whether picking it automatically is sensible, a backend can be usable and still not the default
  automatic?: boolean
}

// the first available automatic candidate wins, for the recommendation and for applying without a choice
function backendCandidates(desktopEnv: WallpaperEnvironment['desktopEnv'], displayServer: WallpaperEnvironment['displayServer']): BackendCandidate[] {
  const wayland = displayServer === 'wayland'
  const hyprland = desktopEnv === 'hyprland'
  return [
    { backend: 'gsettings', available: desktopEnv === 'gnome' },
    { backend: 'qdbus', available: desktopEnv === 'kde' && isHostCommandAvailable('qdbus') },
    { backend: 'hyprpaper', available: hyprland && hasHyprpaper(), automatic: hyprland && prefersHyprpaper() },
    { backend: 'swww', available: !!swwwCommand(), automatic: wayland },
    { backend: 'swaybg', available: isHostCommandAvailable('swaybg'), automatic: wayland },
    { backend: 'feh', available: isHostCommandAvailable('feh') },
    { backend: 'xwallpaper', available: isHostCommandAvailable('xwallpaper') }
  ]
}

function pickBackend(candidates: BackendCandidate[]): WallpaperBackend | null {
  return candidates.find((c) => c.available && (c.automatic ?? true))?.backend ?? null
}

export function detectEnvironment(): WallpaperEnvironment {
  if (envCache) return envCache

  const platform = os.platform()
  const displayServer = detectDisplayServer()
  const desktopEnv = detectDesktopEnv()
  const native = platform === 'win32' ? 'windows' : platform === 'darwin' ? 'macos' : null
  const candidates = native ? [] : backendCandidates(desktopEnv, displayServer)

  envCache = {
    displayServer,
    desktopEnv,
    availableBackends: native ? [native] : candidates.filter((c) => c.available).map((c) => c.backend),
    recommendedBackend: native ?? pickBackend(candidates) ?? 'auto',
    linuxWallpaperEngine: getLweStatus()
  }
  return envCache
}

export async function applyWallpaper(imagePath: string, backend?: WallpaperBackend): Promise<void> {
  const platform = os.platform()
  if (platform === 'linux') {
    await applyLinux(imagePath, backend)
  } else if (platform === 'darwin') {
    await applyMacOS(imagePath)
  } else if (platform === 'win32') {
    await applyWindows(imagePath)
  } else {
    throw new Error(`Unsupported platform: ${platform}`)
  }
}

async function applyLinux(imagePath: string, preferredBackend?: WallpaperBackend): Promise<void> {
  if (preferredBackend && preferredBackend !== 'auto') {
    await applyWithBackend(preferredBackend, imagePath)
    return
  }

  const backend = pickBackend(backendCandidates(detectDesktopEnv(), detectDisplayServer()))
  if (!backend) {
    throw new Error(
      'No supported wallpaper backend found. Please install awww/swww or swaybg (Wayland), hyprpaper (Hyprland) or feh (X11).'
    )
  }
  await applyWithBackend(backend, imagePath)
}

async function applyWithBackend(backend: WallpaperBackend, imagePath: string): Promise<void> {
  switch (backend) {
    case 'hyprpaper':
      await applyHyprpaper(imagePath)
      break
    case 'swww':
      await applySwww(imagePath)
      break
    case 'swaybg':
      await applySwaybg(imagePath)
      break
    case 'feh':
      await execFileAsync(...hostCommand('feh', ['--bg-fill', imagePath]))
      break
    case 'xwallpaper':
      await execFileAsync(...hostCommand('xwallpaper', ['--zoom', imagePath]))
      break
    case 'gsettings':
      await execFileAsync(...hostCommand('gsettings', [
        'set',
        'org.gnome.desktop.background',
        'picture-uri',
        fileUri(imagePath)
      ]))
      break
    case 'qdbus':
      await execFileAsync(...hostCommand('qdbus', [
        'org.kde.plasmashell',
        '/PlasmaShell',
        'org.kde.PlasmaShell.evaluateScript',
        plasmaWallpaperScript(imagePath)
      ]))
      break
    case 'windows':
      await applyWindows(imagePath)
      break
    case 'macos':
      await applyMacOS(imagePath)
      break
    default:
      throw new Error(`Unknown backend: ${backend}`)
  }
}

async function applyMacOS(imagePath: string): Promise<void> {
  await execFileAsync('osascript', finderWallpaperArgs(imagePath))
}

async function applyWindows(imagePath: string): Promise<void> {
  // via the environment to avoid injection
  const script = `
    Add-Type -TypeDefinition @'
    using System.Runtime.InteropServices;
    public class Wallpaper {
      [DllImport("user32.dll", CharSet=CharSet.Auto)]
      public static extern int SystemParametersInfo(int uAction, int uParam, string lpvParam, int fuWinIni);
    }
'@
    [Wallpaper]::SystemParametersInfo(20, 0, $env:WE_WALLPAPER_PATH, 3)
  `
  await execFileAsync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: { ...process.env, WE_WALLPAPER_PATH: imagePath }
  })
}

function findWallpaperImage(dirPath: string): string {
  if (!fs.existsSync(dirPath)) {
    throw new Error(`Directory not found: ${dirPath}`)
  }
  if (!isDirSync(dirPath)) {
    return dirPath
  }

  const files = fs.readdirSync(dirPath)

  const preview = files.find((f) => f.toLowerCase().startsWith('preview'))
  if (preview && IMAGE_EXTENSIONS.includes(path.extname(preview).toLowerCase())) {
    return path.join(dirPath, preview)
  }

  const image = files.find((f) => IMAGE_EXTENSIONS.includes(path.extname(f).toLowerCase()))
  if (image) return path.join(dirPath, image)

  throw new Error(`No image found in ${dirPath}`)
}

// the engine's own default needs no flag
function defaultVolumeArg(): number | undefined {
  const volume = getDefaultWallpaperVolume()
  return volume === DEFAULT_ENGINE_VOLUME ? undefined : volume
}

export type LaunchSettings = Pick<WallpaperMeta, 'type'> & Partial<WallpaperMeta>

export async function lweOptionsFor(
  wallpaper: LaunchSettings,
  options: { fps?: number; volume?: number; transition?: TransitionMode; transitionDuration?: TransitionDuration } = {}
): Promise<LweLaunchOptions> {
  let fps = options.fps ?? wallpaper.fpsOverride
  if (fps === undefined && wallpaper.type === 'video' && wallpaper.localPath && getRecommendedFpsEnabled()) {
    const videoFile = findWallpaperVideoFile(wallpaper.localPath, wallpaper.file)
    if (videoFile) fps = await getVideoFps(videoFile)
  }
  if (fps === undefined && wallpaper.type === 'web' && getRecommendedWebFpsEnabled()) {
    fps = RECOMMENDED_WEB_FPS
  }
  fps = fps ?? getDefaultFps() ?? undefined

  return {
    engineFlags: resolveEngineFlags(
      {
        ...getGlobalEngineFlags(),
        ...(options.transition !== undefined ? { transition: options.transition } : {}),
        ...(options.transitionDuration !== undefined ? { transitionDuration: options.transitionDuration } : {})
      },
      wallpaper.engineFlags
    ),
    fps,
    volume: options.volume ?? wallpaper.volumeOverride ?? defaultVolumeArg(),
    disabledObjects: wallpaper.disabledObjects,
    enabledObjects: wallpaper.enabledObjects,
    disabledEffects: wallpaper.disabledEffects,
    enabledEffects: wallpaper.enabledEffects,
    propertyOverrides: wallpaper.propertyOverrides,
    // always sent: xray state lives in the running engine, a hotswap must clear it
    xrayMode: wallpaper.xrayDisabled ? 'disabled' : wallpaper.xrayFullReveal ? 'full' : 'normal',
    scalingMode: wallpaper.scalingMode,
    zoom: wallpaper.zoom,
    offsetX: wallpaper.offsetX,
    offsetY: wallpaper.offsetY,
    alignment: wallpaper.alignment,
    clampMode: wallpaper.clampMode,
    disableParallax: wallpaper.disableParallax ?? false,
    expandCanvas: wallpaper.expandCanvas ?? false,
    repairAssets: wallpaper.repairAssets ?? false,
    cornerColor: wallpaper.cornerColor,
    imageAdjustments: wallpaper.imageAdjustments,
    speed: wallpaper.playbackSpeed,
    videoSegments: wallpaper.type === 'video' ? videoSegmentsOf(wallpaper) : undefined,
    audioSensitivity: wallpaper.audioSensitivity,
    soundVolume: wallpaper.soundVolume,
    customArgs: wallpaper.customArgs
  }
}

export function isAnimatedWallpaper(wallpaper: WallpaperMeta): boolean {
  return playsInEngine(wallpaper.type)
}

export function usesEngine(wallpaper: WallpaperMeta): boolean {
  return isAnimatedWallpaper(wallpaper) && os.platform() === 'linux' && getLweStatus().installed
}

export async function applyWallpaperMeta(
  wallpaper: WallpaperMeta,
  options: {
    fps?: number
    volume?: number
    backend?: WallpaperBackend
    dependencyPrompt?: 'always' | 'once' | 'never'
    screen?: ScreenTarget
    span?: string[]
    forceFresh?: boolean
    transition?: TransitionMode
    transitionDuration?: TransitionDuration
  } = {}
): Promise<string> {
  if (!wallpaper.localPath) throw new Error(`Wallpaper ${wallpaper.id} has no local path`)

  await ensureDependencyInstalled(wallpaper, options.dependencyPrompt)

  if (usesEngine(wallpaper)) {
    await launchLweAsync(wallpaper.localPath, {
      ...(await lweOptionsFor(wallpaper, options)),
      screen: options.screen,
      span: options.span,
      forceFresh: options.forceFresh || needsFreshLaunch(wallpaper.compat)
    })
    return wallpaper.localPath
  }

  const appliedPath = findWallpaperImage(wallpaper.localPath)
  await applyWallpaper(appliedPath, options.backend)
  return appliedPath
}
