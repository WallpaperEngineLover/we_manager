import * as fs from 'fs'
import * as path from 'path'
import { screen } from 'electron'
import type { WallpaperMeta } from '@shared/types'
import { type QuickTrim, type ScreenSize, type VideoInfo, type VideoProbe } from '@shared/video-tools'
import { getWallpaper, normalizeType, readProjectJson, updateWallpaper } from './library.service'
import { getConfiguredWorkshopPath } from './config.service'
import { isInsideDir } from '../utils/contained'
import { t } from '../i18n'
import { ffprobeSource, run } from './video-ffmpeg'
import { trimAsCut, trimAsCuts, videoSegmentsOf } from '@shared/videoTrim'
import { OptimizeError, type Job } from './video-job-state'

interface FfprobeStream {
  codec_type?: string
  codec_name?: string
  width?: number
  height?: number
  r_frame_rate?: string
  avg_frame_rate?: string
  pix_fmt?: string
}

function frameRate(raw?: string): number {
  const [num, den] = (raw ?? '').split('/').map(Number)
  return num && den ? num / den : 0
}

export async function probeFile(file: string, owner?: Job): Promise<VideoInfo> {
  const source = ffprobeSource()
  if (!source) throw new Error(t('optimize.errNoFfmpeg'))
  const out = await run(
    source,
    'ffprobe',
    [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_type,codec_name,width,height,r_frame_rate,avg_frame_rate,pix_fmt:format=duration,size',
      '-of',
      'json',
      file
    ],
    30_000,
    owner
  )
  const parsed = JSON.parse(out) as {
    streams?: FfprobeStream[]
    format?: { duration?: string; size?: string }
  }
  const video = parsed.streams?.find((s) => s.codec_type === 'video')
  if (!video?.width || !video.height) throw new OptimizeError('skip', t('optimize.errNotVideo'))
  return {
    codec: video.codec_name ?? '',
    width: video.width,
    height: video.height,
    fps: frameRate(video.avg_frame_rate) || frameRate(video.r_frame_rate),
    duration: Number(parsed.format?.duration) || 0,
    size: Number(parsed.format?.size) || (await fs.promises.stat(file)).size,
    bitDepth: /p1[0-6]|10(le|be)/.test(video.pix_fmt ?? '') ? 10 : 8,
    hasAudio: !!parsed.streams?.some((s) => s.codec_type === 'audio')
  }
}

/** Steam validates its workshop folders and puts the files back, anything inside one is off limits */
export function isSteamManagedPath(dir: string): boolean {
  const resolved = path.resolve(dir)
  const parts = resolved.split(path.sep)
  if (parts.some((part, i) => part.toLowerCase() === 'steamapps' && parts[i + 1]?.toLowerCase() === 'workshop'))
    return true
  const workshop = getConfiguredWorkshopPath()
  if (!workshop) return false
  return isInsideDir(workshop, resolved, true)
}

export function requireVideo(id: string): {
  wallpaper: WallpaperMeta
  dir: string
  file: string
} {
  let wallpaper = getWallpaper(id)
  if (!wallpaper?.localPath) throw new OptimizeError('skip', t('optimize.errNotVideo'))
  const project = readProjectJson(wallpaper.localPath)
  const type = project ? normalizeType(project.type, project.file) : wallpaper.type
  const fileName = project?.file ?? wallpaper.file
  if (type !== 'video' || !fileName) throw new OptimizeError('skip', t('optimize.errNotVideo'))
  if (wallpaper.source === 'workshop' || isSteamManagedPath(wallpaper.localPath))
    throw new OptimizeError('skip', t('optimize.errSteam'))
  const dir = path.resolve(wallpaper.localPath)
  const file = path.resolve(dir, fileName)
  if (!isInsideDir(dir, file)) throw new OptimizeError('skip', t('optimize.errNotVideo'))
  if (wallpaper.type !== type || wallpaper.file !== fileName) {
    updateWallpaper(id, { type, file: fileName })
    wallpaper = { ...wallpaper, type, file: fileName }
  }
  return { wallpaper, dir, file }
}

function screenSizes(): ScreenSize[] {
  const seen = new Set<string>()
  const sizes: ScreenSize[] = []
  for (const display of screen.getAllDisplays()) {
    const width = Math.round(display.size.width * display.scaleFactor)
    const height = Math.round(display.size.height * display.scaleFactor)
    if (seen.has(`${width}x${height}`)) continue
    seen.add(`${width}x${height}`)
    sizes.push({ name: display.label || String(display.id), width, height })
  }
  return sizes
}

export async function probeWallpaper(id: string): Promise<VideoProbe> {
  const { file, wallpaper } = requireVideo(id)
  const info = await probeFile(file)
  const playable = ['.mp4', '.webm'].includes(path.extname(file).toLowerCase())
  const previewUrl = playable ? `wallpaper://${file.split(path.sep).map(encodeURIComponent).join('/')}` : null
  return { info, screens: screenSizes(), trim: trimAsCuts(wallpaper, info.duration), previewUrl }
}

export async function quickTrims(ids: string[]): Promise<QuickTrim[]> {
  const found: QuickTrim[] = []
  for (const id of ids) {
    try {
      const { file, wallpaper } = requireVideo(id)
      if (videoSegmentsOf(wallpaper).length === 0) continue
      const cut = trimAsCut(wallpaper, (await probeFile(file)).duration)
      if (cut) found.push({ id, title: wallpaper.title, ...cut })
    } catch {}
  }
  return found
}
