import * as fs from 'fs'
import * as path from 'path'
import { VIDEO_EXTENSIONS } from '@shared/constants'
import { FPS_MAX } from '@shared/video-tools'
import { isCommandAvailable } from './platform'
import { execFileAsync } from './exec'
import { containedPath } from './contained'
import { exists, fileStamp } from './fsutil'

export async function wallpaperVideoDuration(localPath: string, projectFile?: string): Promise<number | undefined> {
  const file = await findWallpaperVideoFile(localPath, projectFile)
  return file ? getVideoDurationSec(file) : undefined
}

export async function findWallpaperVideoFile(localPath: string, projectFile?: string): Promise<string | undefined> {
  // project.json names the file itself, so it must stay inside the wallpaper's folder
  const direct = containedPath(localPath, projectFile)
  if (direct && (await exists(direct))) return direct
  try {
    const video = (await fs.promises.readdir(localPath)).find((f) => VIDEO_EXTENSIONS.includes(path.extname(f).toLowerCase()))
    return video ? path.join(localPath, video) : undefined
  } catch {
    return undefined
  }
}

export function frameRate(raw?: string): number {
  const [num, den] = (raw ?? '').split('/').map(Number)
  const fps = num / den
  // a WebM without a frame rate reports its time base, 1000
  return fps > 0 && fps <= FPS_MAX ? fps : 0
}

type FfprobeRunner = (args: string[]) => Promise<string | undefined>

const ffprobeOnPath: FfprobeRunner = async (args) => {
  if (!isCommandAvailable('ffprobe')) return undefined
  return (await execFileAsync('ffprobe', args, { timeout: 10_000, encoding: 'utf8' })).stdout
}

let runner = ffprobeOnPath

/** The app's own runner also finds an ffprobe it downloaded or the host's one outside a Flatpak */
export function setFfprobe(run: FfprobeRunner | undefined): void {
  runner = run ?? ffprobeOnPath
  probeCache.clear()
}

export function probeVideoStream(file: string, entries: string, format: string): Promise<string | undefined> {
  return runner(['-v', 'error', '-select_streams', 'v:0', '-show_entries', entries, '-of', format, file])
}

// Probing spawns ffprobe, so cache per file for the lifetime of the process (playlists
// reapply the same wallpapers repeatedly).
const fpsCache = new Map<string, number | undefined>()

export async function getVideoFps(filePath: string): Promise<number | undefined> {
  if (fpsCache.has(filePath)) return fpsCache.get(filePath)

  try {
    const stdout = await probeVideoStream(filePath, 'stream=r_frame_rate,avg_frame_rate', 'csv=p=0')
    if (stdout === undefined) return undefined
    const [rRate, avgRate] = stdout.trim().split('\n')[0]?.split(',') ?? []
    const fps = Math.round(frameRate(rRate) || frameRate(avgRate)) || undefined
    fpsCache.set(filePath, fps)
    return fps
  } catch {
    return undefined
  }
}

export interface VideoProbe {
  duration: number
  codec?: string
}

// per version of the file: one replaced or edited outside the app is measured again
const probeCache = new Map<string, { version: string; probe: VideoProbe | undefined }>()

export async function getVideoProbe(filePath: string): Promise<VideoProbe | undefined> {
  const version = await fileStamp(filePath)
  const known = probeCache.get(filePath)
  if (known?.version === version) return known.probe

  try {
    const stdout = await probeVideoStream(filePath, 'stream=codec_name:format=duration', 'json')
    if (stdout === undefined) return undefined
    const parsed = JSON.parse(stdout) as { streams?: { codec_name?: string }[]; format?: { duration?: string } }
    const duration = Number(parsed.format?.duration)
    const probe = isFinite(duration) && duration > 0 ? { duration, codec: parsed.streams?.[0]?.codec_name } : undefined
    probeCache.set(filePath, { version, probe })
    return probe
  } catch {
    return undefined
  }
}

export async function getVideoDurationSec(filePath: string): Promise<number | undefined> {
  return (await getVideoProbe(filePath))?.duration
}

export function forgetVideoProbe(filePath: string): void {
  fpsCache.delete(filePath)
  probeCache.delete(filePath)
}
