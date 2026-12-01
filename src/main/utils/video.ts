import * as fs from 'fs'
import * as path from 'path'
import { isCommandAvailable } from './platform'
import { execFileAsync } from './exec'
import { containedPath } from './contained'
import { exists } from './fsutil'

const VIDEO_EXTENSIONS = ['.mp4', '.webm', '.avi', '.mkv', '.mov', '.m4v']

function firstVideo(localPath: string, files: string[]): string | undefined {
  const video = files.find((f) => VIDEO_EXTENSIONS.includes(path.extname(f).toLowerCase()))
  return video ? path.join(localPath, video) : undefined
}

export function findWallpaperVideoFile(localPath: string, projectFile?: string): string | undefined {
  // project.json names the file itself, so it must stay inside the wallpaper's folder
  const direct = containedPath(localPath, projectFile)
  if (direct && fs.existsSync(direct)) return direct
  try {
    return firstVideo(localPath, fs.readdirSync(localPath))
  } catch {
    return undefined
  }
}

export async function findWallpaperVideoFileAsync(localPath: string, projectFile?: string): Promise<string | undefined> {
  const direct = containedPath(localPath, projectFile)
  if (direct && (await exists(direct))) return direct
  try {
    return firstVideo(localPath, await fs.promises.readdir(localPath))
  } catch {
    return undefined
  }
}

function parseFrameRate(raw?: string): number | undefined {
  if (!raw) return undefined
  const [num, den] = raw.split('/').map(Number)
  if (!num || !den) return undefined
  const fps = num / den
  if (!isFinite(fps) || fps <= 0) return undefined
  return Math.round(fps)
}

// Probing spawns ffprobe, so cache per file for the lifetime of the process (playlists
// reapply the same wallpapers repeatedly).
const fpsCache = new Map<string, number | undefined>()

export async function getVideoFps(filePath: string): Promise<number | undefined> {
  if (fpsCache.has(filePath)) return fpsCache.get(filePath)
  if (!isCommandAvailable('ffprobe')) return undefined

  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=r_frame_rate,avg_frame_rate',
      '-of', 'csv=p=0',
      filePath
    ], { timeout: 10_000, encoding: 'utf8' })

    const [rRate, avgRate] = stdout.trim().split('\n')[0]?.split(',') ?? []
    const fps = parseFrameRate(rRate) ?? parseFrameRate(avgRate)
    fpsCache.set(filePath, fps)
    return fps
  } catch {
    fpsCache.set(filePath, undefined)
    return undefined
  }
}

export interface VideoProbe {
  duration: number
  codec?: string
}

const probeCache = new Map<string, VideoProbe | undefined>()

type ExternalProbe = (file: string) => Promise<VideoProbe | undefined>
let externalProbe: ExternalProbe | undefined

export function setVideoProbe(probe: ExternalProbe | undefined): void {
  externalProbe = probe
  probeCache.clear()
}

export async function getVideoProbe(filePath: string): Promise<VideoProbe | undefined> {
  if (probeCache.has(filePath)) return probeCache.get(filePath)
  if (externalProbe) {
    const measured = await externalProbe(filePath)
    if (measured !== undefined) probeCache.set(filePath, measured)
    return measured
  }
  if (!isCommandAvailable('ffprobe')) return undefined

  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=codec_name:format=duration',
      '-of', 'json',
      filePath
    ], { timeout: 10_000, encoding: 'utf8' })

    const parsed = JSON.parse(stdout) as { streams?: { codec_name?: string }[]; format?: { duration?: string } }
    const duration = Number(parsed.format?.duration)
    const result = isFinite(duration) && duration > 0 ? { duration, codec: parsed.streams?.[0]?.codec_name } : undefined
    probeCache.set(filePath, result)
    return result
  } catch {
    probeCache.set(filePath, undefined)
    return undefined
  }
}

export async function getVideoDurationSec(filePath: string): Promise<number | undefined> {
  return (await getVideoProbe(filePath))?.duration
}

/** the file was replaced, what was probed about it is stale */
export function forgetVideoProbe(filePath: string): void {
  fpsCache.delete(filePath)
  probeCache.delete(filePath)
}
