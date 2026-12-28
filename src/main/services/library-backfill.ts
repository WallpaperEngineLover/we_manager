import { IpcChannels } from '@shared/ipc-channels'
import type { WallpaperMeta } from '@shared/types'
import { resolutionsFromTags } from '@shared/resolutions'
import { detectFeatures, type WallpaperFeatures } from '../utils/hdr'
import { forEachLimit } from '../utils/concurrency'
import { isWorkshopId } from '../utils/localLibrary'
import { sendToRenderer } from '../utils/notifyWindow'
import { isSteamRunning } from './steam.service'
import { getWorkshopDetails, type WorkshopDetails } from './workshop.service'
import { sameTags, store } from './library-store'

function isFromWorkshop(w: WallpaperMeta): boolean {
  return (w.source === 'workshop' || w.source === 'local') && isWorkshopId(w.id)
}

// bump when resolutionsFromTags() changes
const RESOLUTIONS_VERSION = 2

// resolution comes only from live tags, older or offline imports need this pass
export async function backfillResolutions(): Promise<boolean> {
  if (!isSteamRunning()) return false

  const rederive = store.get('resolutionsVersion') !== RESOLUTIONS_VERSION
  const ids = Object.values(store.get('wallpapers'))
    .filter((w) => isFromWorkshop(w) && (rederive || w.resolutions === undefined))
    .map((w) => w.id)

  let details = new Map<string, WorkshopDetails>()
  if (ids.length > 0) {
    try {
      details = await getWorkshopDetails(ids)
    } catch {
      return false
    }
  }

  // other writes may have landed during the fetch
  const wallpapers = store.get('wallpapers')
  let changed = false
  for (const id of ids) {
    const w = wallpapers[id]
    if (!w) continue
    const live = details.get(id)?.tags
    // removed or private items get "none" instead of being asked every tick
    const resolutions = live ? resolutionsFromTags(live) : (w.resolutions ?? [])
    if (sameTags(w.resolutions, resolutions)) continue
    wallpapers[id] = { ...w, resolutions }
    changed = true
  }
  if (changed) store.set('wallpapers', wallpapers)
  if (rederive) store.set('resolutionsVersion', RESOLUTIONS_VERSION)
  if (ids.length > 0) {
    console.log(`[Library] Resolution tags fetched for ${details.size} of ${ids.length} items`)
  }
  return changed
}

// undecided this session (no ffprobe, unreadable files), not re-read every tick
const hdrUndecided = new Set<string>()
let hdrPassRunning = false
let hdrPassQueued = false

export function queueHdrCheck(): void {
  void backfillHdr().then((changed) => {
    if (changed) sendToRenderer(IpcChannels.EVENT_LIBRARY_CHANGED)
  })
}

/** Also asks again about those that could not be decided so far */
export function recheckHdr(): void {
  hdrUndecided.clear()
  queueHdrCheck()
}

// HDR and HRTF share one scene read
async function backfillHdr(): Promise<boolean> {
  if (hdrPassRunning) {
    hdrPassQueued = true
    return false
  }
  hdrPassRunning = true
  try {
    const pending = Object.values(store.get('wallpapers')).filter(
      (w) => (w.hdr === undefined || w.hrtf === undefined) && !!w.localPath && !w.downloading && !hdrUndecided.has(w.id)
    )
    if (pending.length === 0) return false

    let changed = false
    let results = new Map<string, WallpaperFeatures>()
    const flush = (): void => {
      if (results.size === 0) return
      const wallpapers = store.get('wallpapers')
      for (const [id, features] of results) {
        if (wallpapers[id]) wallpapers[id] = { ...wallpapers[id], ...features }
      }
      store.set('wallpapers', wallpapers)
      results = new Map()
      changed = true
    }

    // enough for SSDs without making HDDs seek back and forth
    await forEachLimit(pending, 4, async (w) => {
      const features = await detectFeatures(w).catch((): WallpaperFeatures => ({}))
      const known = Object.fromEntries(
        Object.entries(features).filter(([, value]) => value !== undefined)
      ) as WallpaperFeatures
      if (features.hdr === undefined || features.hrtf === undefined) hdrUndecided.add(w.id)
      if (Object.keys(known).length > 0) {
        results.set(w.id, known)
        if (results.size >= 500) flush()
      }
    })
    flush()

    console.log(`[Library] HDR/HRTF check: ${pending.length} items read, ${hdrUndecided.size} undecided`)
    return changed
  } finally {
    hdrPassRunning = false
    if (hdrPassQueued) {
      hdrPassQueued = false
      queueHdrCheck()
    }
  }
}
