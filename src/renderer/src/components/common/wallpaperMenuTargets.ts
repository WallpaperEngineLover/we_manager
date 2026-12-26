import { isOwnFolder, isOwnWallpaper } from '@shared/ownWallpaper'
import { playsInEngine, type WallpaperMeta } from '@shared/types'
import { canBrowseCreator, canUnsubscribe, hasBackup, isOptimizableVideo, isPlayable, videoPath } from '../../utils/wallpaper'

const onlyOne = (wallpapers: WallpaperMeta[]) => (wallpapers.length === 1 ? wallpapers[0] : undefined)

export function menuTargets(wallpapers: WallpaperMeta[], workshopLocked: boolean) {
  const single = onlyOne(wallpapers)
  const transferable = wallpapers.filter(isPlayable)
  const splittable = wallpapers.filter((w) => isPlayable(w) && playsInEngine(w.type))
  return {
    backupable: wallpapers.filter((w) => w.source === 'workshop'),
    freedBytes: wallpapers.reduce((sum, w) => (w.source === 'workshop' ? sum + (w.fileSize ?? 0) : sum), 0),
    backups: wallpapers.filter(hasBackup),
    // the user's own folders have no Steam subscription, they are deleted from disk instead
    deletable: wallpapers.filter(isOwnFolder),
    taggable: wallpapers.filter(isOwnWallpaper),
    unsubscribable: wallpapers.filter(canUnsubscribe),
    transferable,
    // a move deletes the original, which a locked workshop folder does not allow, copies still work
    moveLocked: workshopLocked && transferable.some((w) => w.source === 'workshop'),
    // Steam puts workshop folders back when it validates them, only copies outside it can be changed
    optimizable: single && isOptimizableVideo(single) && isPlayable(single) ? single : undefined,
    quickable: wallpapers.filter(isOptimizableVideo),
    publishable: single && isOwnFolder(single) ? single : undefined,
    video: wallpapers.map(videoPath).find(Boolean),
    splittable,
    spannable: single && onlyOne(splittable),
    creatorSource: single && canBrowseCreator(single) ? single : undefined
  }
}
