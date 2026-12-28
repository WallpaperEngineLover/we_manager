import * as os from 'os'
import * as fs from 'fs'
import * as path from 'path'
import { detectDisplayServer, detectDesktopEnv } from '../utils/platform'
import { hostCommand, invalidateHostCommandCache, isHostCommandAvailable } from '../utils/flatpak'
import { fileUri, finderWallpaperArgs, plasmaWallpaperScript } from '../utils/wallpaperScripts'
import {
  playsInEngine,
  type ScreenTarget,
  type TransitionDuration,
  type TransitionMode,
  type WallpaperMeta
} from '@shared/types'
import { getLweStatus } from './lwe-binary'
import { launchLweAsync } from './lwe-launch'
import { stopLwe } from './lwe-instances'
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
import { DEFAULT_ENGINE_VOLUME, DEFAULT_LWE_FPS, IMAGE_EXTENSIONS, RECOMMENDED_WEB_FPS } from '@shared/constants'
import { resolveEngineFlags } from '@shared/engineFlags'
import { needsFreshLaunch } from '@shared/compat'
import { videoSegmentsOf } from '@shared/videoTrim'
import { applyHyprpaper, applySwaybg, applySwww, prefersHyprpaper, swwwCommand } from './static-wallpaper.service'
import { execFileAsync } from '../utils/exec'
import { isDirSync } from '../utils/fsutil'

// Plasma 6 distributions have it under a Qt 6 name, the calls are the same
const QDBUS_NAMES = ['qdbus6', 'qdbus-qt6', 'qdbus']
const qdbusCommand = (): string | undefined => QDBUS_NAMES.find((name) => isHostCommandAvailable(name))

const BACKEND_COMMANDS = [...QDBUS_NAMES, 'hyprpaper', 'hyprctl', 'awww', 'swww', 'swaybg', 'feh', 'xwallpaper']

type WallpaperBackend = 'gsettings' | 'qdbus' | 'hyprpaper' | 'swww' | 'swaybg' | 'feh' | 'xwallpaper'

function pickBackend(): WallpaperBackend | undefined {
  const desktopEnv = detectDesktopEnv()
  const wayland = detectDisplayServer() === 'wayland'
  const inOrder: [WallpaperBackend, () => boolean][] = [
    ['gsettings', () => desktopEnv === 'gnome'],
    ['qdbus', () => desktopEnv === 'kde' && !!qdbusCommand()],
    ['hyprpaper', () => desktopEnv === 'hyprland' && prefersHyprpaper()],
    ['swww', () => wayland && !!swwwCommand()],
    ['swaybg', () => wayland && isHostCommandAvailable('swaybg')],
    ['feh', () => isHostCommandAvailable('feh')],
    ['xwallpaper', () => isHostCommandAvailable('xwallpaper')]
  ]
  return inOrder.find(([, usable]) => usable())?.[0]
}

export async function applyWallpaper(imagePath: string): Promise<void> {
  const platform = os.platform()
  if (platform === 'linux') {
    await applyLinux(imagePath)
  } else if (platform === 'darwin') {
    await applyMacOS(imagePath)
  } else if (platform === 'win32') {
    await applyWindows(imagePath)
  } else {
    throw new Error(`Unsupported platform: ${platform}`)
  }
}

async function applyLinux(imagePath: string): Promise<void> {
  const backend = pickBackend()
  if (!backend) {
    // the message asks to install one, the next try has to find it
    BACKEND_COMMANDS.forEach(invalidateHostCommandCache)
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
    case 'gsettings': {
      const set = (key: string) =>
        execFileAsync(...hostCommand('gsettings', ['set', 'org.gnome.desktop.background', key, fileUri(imagePath)]))
      await set('picture-uri')
      // shown in the dark style, missing before GNOME 42
      await set('picture-uri-dark').catch(() => {})
      break
    }
    case 'qdbus':
      await execFileAsync(...hostCommand(qdbusCommand() ?? 'qdbus', [
        'org.kde.plasmashell',
        '/PlasmaShell',
        'org.kde.PlasmaShell.evaluateScript',
        plasmaWallpaperScript(imagePath)
      ]))
      break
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
export function defaultVolumeArg(): number | undefined {
  const volume = getDefaultWallpaperVolume()
  return volume === DEFAULT_ENGINE_VOLUME ? undefined : volume
}

export type LaunchSettings = Pick<WallpaperMeta, 'type'> & Partial<WallpaperMeta>

async function fpsOf(wallpaper: LaunchSettings): Promise<number | undefined> {
  // the engine refuses to start with a decimal, and earlier versions could save one
  if (wallpaper.fpsOverride !== undefined) return Math.trunc(wallpaper.fpsOverride)
  if (wallpaper.type === 'video' && wallpaper.localPath && getRecommendedFpsEnabled()) {
    const videoFile = await findWallpaperVideoFile(wallpaper.localPath, wallpaper.file)
    const videoFps = videoFile && (await getVideoFps(videoFile))
    if (videoFps) return videoFps
  }
  if (wallpaper.type === 'web' && getRecommendedWebFpsEnabled()) return RECOMMENDED_WEB_FPS
  return getDefaultFps() ?? undefined
}

// the engine starts a web page's browser at 60 unless its limit is higher by then, and that stays
const WEB_LIVE_MAX_FPS = 60

/** The limit a running engine can take for this wallpaper, null when only a new start gets there */
export async function liveFpsOf(wallpaper: LaunchSettings): Promise<number | null> {
  const fps = (await fpsOf(wallpaper)) ?? DEFAULT_LWE_FPS
  return wallpaper.type === 'web' && fps > WEB_LIVE_MAX_FPS ? null : fps
}

export async function lweOptionsFor(
  wallpaper: LaunchSettings,
  options: { fps?: number; volume?: number; forceFresh?: boolean; transition?: TransitionMode; transitionDuration?: TransitionDuration } = {}
): Promise<LweLaunchOptions> {
  const fps = options.fps ?? (await fpsOf(wallpaper))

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
    customArgs: wallpaper.customArgs,
    forceFresh: options.forceFresh || needsFreshLaunch(wallpaper.compat)
  }
}

export function isAnimatedWallpaper(wallpaper: WallpaperMeta): boolean {
  return playsInEngine(wallpaper.type)
}

export function usesEngine(wallpaper: WallpaperMeta): boolean {
  return isAnimatedWallpaper(wallpaper) && os.platform() === 'linux' && getLweStatus().installed
}

export type DependencyPrompt = 'always' | 'once' | 'never'

export interface ApplyOptions {
  volume?: number
  dependencyPrompt?: DependencyPrompt
  screen?: ScreenTarget
  span?: string[]
  forceFresh?: boolean
  transition?: TransitionMode
  transitionDuration?: TransitionDuration
  /** Asked after the dependency prompt and ffprobe, which take their time: true leaves the screen as it is */
  overtaken?: () => boolean
}

/** The file it put up, null when `overtaken` stopped it */
export async function applyWallpaperMeta(wallpaper: WallpaperMeta, options: ApplyOptions = {}): Promise<string | null> {
  if (!wallpaper.localPath) throw new Error(`Wallpaper ${wallpaper.id} has no local path`)

  await ensureDependencyInstalled(wallpaper, options.dependencyPrompt)

  if (usesEngine(wallpaper)) {
    const launchOptions = await lweOptionsFor(wallpaper, options)
    if (options.overtaken?.()) return null
    await launchLweAsync(wallpaper.localPath, { ...launchOptions, screen: options.screen, span: options.span })
    return wallpaper.localPath
  }

  const appliedPath = findWallpaperImage(wallpaper.localPath)
  if (options.overtaken?.()) return null
  await applyWallpaper(appliedPath)
  // an engine there draws above the desktop's own background
  await stopLwe(options.screen)
  return appliedPath
}
