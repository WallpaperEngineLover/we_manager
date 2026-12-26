import type { LanVideoPosition } from '@shared/lanSync'
import type { ScreenTarget, WallpaperMeta } from '@shared/types'
import { normalizeVideoSegments, videoPositionAt, videoSegmentsOf } from '@shared/videoTrim'
import { wallpaperVideoDuration } from '../utils/video'
import { getWallpaper } from './library-store'
import { supports } from './lwe-features'
import { seekLweVideo } from './lwe-hotswap'
import { instanceCovering, liveInstances, stillRuns, type LweInstance } from './lwe-instances'

// a seek is a visible jump, videos this close are left alone
const TOLERANCE_MS = 200

const plays = (inst: LweInstance, wallpaper: WallpaperMeta): boolean =>
  inst.wallpaperPath === wallpaper.localPath && !!inst.shownAt && !inst.paused

function shownVideo(wallpaperId: string): WallpaperMeta | null {
  const wallpaper = getWallpaper(wallpaperId)
  return wallpaper?.type === 'video' && wallpaper.localPath ? wallpaper : null
}

export function videoPosition(wallpaperId: string, screen: ScreenTarget): LanVideoPosition | null {
  const wallpaper = shownVideo(wallpaperId)
  const inst = instanceCovering(screen)
  return wallpaper && inst && plays(inst, wallpaper) ? { itemId: wallpaperId, elapsedMs: Date.now() - inst.shownAt! } : null
}

export async function alignVideo(wallpaperId: string, startedAt: number): Promise<void> {
  const wallpaper = shownVideo(wallpaperId)
  // engines that trim videos take a seek too
  if (!wallpaper?.localPath || !supports('videoSegments')) return
  const isOff = (inst: LweInstance): boolean => plays(inst, wallpaper) && Math.abs(inst.shownAt! - startedAt) > TOLERANCE_MS
  if (!liveInstances().some(isOff)) return

  const duration = await wallpaperVideoDuration(wallpaper.localPath, wallpaper.file)
  if (!duration) return
  const segments = normalizeVideoSegments(videoSegmentsOf(wallpaper), duration)
  const speed = wallpaper.playbackSpeed ?? 1

  await Promise.all(
    liveInstances().filter(isOff).map((inst) =>
      seekLweVideo(inst, () => {
        if (!stillRuns(inst) || !isOff(inst)) return null
        inst.shownAt = startedAt
        return videoPositionAt(((Date.now() - startedAt) / 1000) * speed, duration, segments)
      })
    )
  )
}
