import type { WallpaperMeta } from '@shared/types'
import { openCacheStore } from '../utils/safeStore'
import { isSteamRunning } from './steam.service'
import { getUnavailableWorkshopItems } from './workshop.service'
import { applyWallpaperChanges } from './library-records'
import { store } from './library-store'

const UNAVAILABLE_RECHECK_MS = 24 * 60 * 60 * 1000
const UNAVAILABLE_BATCH = 200
// Steam can leave an id out of an answer without failing, so a new flag is asked about once more soon
const UNAVAILABLE_CONFIRM_MS = 5 * 60 * 1000
const UNAVAILABLE_RETRY_AFTER_FAILURE_MS = 15 * 60 * 1000
const unavailableStore = openCacheStore<{ checkedAt: Record<string, number> }>({
  name: 'unavailable-check',
  defaults: { checkedAt: {} }
})
let unavailableFailedAt = 0

export async function checkUnavailableWallpapers(all = false): Promise<{
  checked: number
  unavailable: number
  changed: boolean
  failed: boolean
}> {
  if (!isSteamRunning()) return { checked: 0, unavailable: 0, changed: false, failed: true }
  if (!all && Date.now() - unavailableFailedAt < UNAVAILABLE_RETRY_AFTER_FAILURE_MS) {
    return { checked: 0, unavailable: 0, changed: false, failed: true }
  }

  const wallpapers = store.get('wallpapers')
  const candidates = Object.values(wallpapers).filter(
    (w) => w.source === 'workshop' && !!w.localPath && !w.downloading
  )
  if (candidates.length === 0) return { checked: 0, unavailable: 0, changed: false, failed: false }

  const checkedAt = unavailableStore.get('checkedAt') ?? {}
  const now = Date.now()
  const due = all
    ? candidates
    : candidates
        .filter((w) => now - (checkedAt[w.id] ?? 0) >= UNAVAILABLE_RECHECK_MS)
        .sort((a, b) => Number(!!b.unavailable) - Number(!!a.unavailable) || (checkedAt[a.id] ?? 0) - (checkedAt[b.id] ?? 0))
        .slice(0, UNAVAILABLE_BATCH)
  if (due.length === 0) return { checked: 0, unavailable: 0, changed: false, failed: false }

  let unavailableIds: Set<string>
  try {
    unavailableIds = await getUnavailableWorkshopItems(due.map((w) => w.id))
  } catch {
    unavailableFailedAt = Date.now()
    return { checked: 0, unavailable: 0, changed: false, failed: true }
  }
  unavailableFailedAt = 0

  const patches: { id: string; patch: Partial<WallpaperMeta> }[] = []
  for (const w of due) {
    const flag = unavailableIds.has(w.id)
    if (!!w.unavailable !== flag) patches.push({ id: w.id, patch: { unavailable: flag } })
  }
  const changed = patches.length > 0
  if (changed) applyWallpaperChanges({ patches })

  const stillThere = new Set(candidates.map((w) => w.id))
  const nextChecked: Record<string, number> = {}
  for (const [id, at] of Object.entries(checkedAt)) if (stillThere.has(id)) nextChecked[id] = at
  for (const w of due) nextChecked[w.id] = now
  if (!all) {
    for (const { id } of patches) {
      if (unavailableIds.has(id)) nextChecked[id] = now - UNAVAILABLE_RECHECK_MS + UNAVAILABLE_CONFIRM_MS
    }
  }
  unavailableStore.set('checkedAt', nextChecked)

  return { checked: due.length, unavailable: unavailableIds.size, changed, failed: false }
}
