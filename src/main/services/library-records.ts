import * as fs from 'fs'
import * as path from 'path'
import { IpcChannels } from '@shared/ipc-channels'
import type { WallpaperMeta } from '@shared/types'
import { normalizeWallpaperFlags } from '@shared/engineFlags'
import { sendToRenderer } from '../utils/notifyWindow'
import { getThumbnailsPath } from '../utils/paths'
import { forgetDuration, revalidateDuration, fillMissingDurations } from '../utils/videoDurationCache'
import { getWallpaper, store } from './library-store'

export function refreshVideoProbe(id: string): void {
  forgetDuration(id)
  const meta = getWallpaper(id)
  if (meta) recheckDuration(meta, false)
}

export function recheckDuration(meta: WallpaperMeta, onlyKnown = true): void {
  void revalidateDuration(meta, onlyKnown).then((changed) => {
    if (changed) sendToRenderer(IpcChannels.EVENT_LIBRARY_CHANGED)
  }, () => {})
}

const DURATION_REFRESH_MS = 2000

let durationPassRunning = false
let durationNext: WallpaperMeta[] | null = null
let lastNotified = 0
let notifyTimer: ReturnType<typeof setTimeout> | undefined

function notifyDurations(): void {
  notifyTimer = undefined
  lastNotified = Date.now()
  sendToRenderer(IpcChannels.EVENT_LIBRARY_CHANGED)
}

function durationLearned(): void {
  if (notifyTimer) return
  const wait = lastNotified + DURATION_REFRESH_MS - Date.now()
  if (wait <= 0) notifyDurations()
  else notifyTimer = setTimeout(notifyDurations, wait)
}

export function probeMissingDurations(shown: WallpaperMeta[]): void {
  if (durationPassRunning) {
    durationNext = shown
    return
  }
  durationPassRunning = true
  void fillMissingDurations(shown, durationLearned, () => durationNext !== null)
    .then((changed) => {
      if (durationNext !== null) return
      const waiting = notifyTimer !== undefined
      if (waiting) clearTimeout(notifyTimer)
      if (changed || waiting) notifyDurations()
    }, () => {})
    .finally(() => {
      durationPassRunning = false
      const next = durationNext
      durationNext = null
      if (next) probeMissingDurations(next)
    })
}

export interface WallpaperPatch {
  id: string
  patch: Partial<WallpaperMeta>
}

// reads the store fresh so changes made during a long scan aren't overwritten
export function applyWallpaperChanges(changes: {
  upserts?: WallpaperMeta[]
  patches?: WallpaperPatch[]
  deletes?: string[]
}): void {
  const wallpapers = store.get('wallpapers')
  for (const meta of changes.upserts ?? []) {
    wallpapers[meta.id] = meta
    recheckDuration(meta)
  }
  for (const { id, patch } of changes.patches ?? []) {
    if (!wallpapers[id]) continue
    wallpapers[id] = { ...wallpapers[id], ...patch, updatedAt: wallpapers[id].updatedAt }
    if (patch.file !== undefined || patch.localPath !== undefined) recheckDuration(wallpapers[id])
  }
  for (const id of changes.deletes ?? []) dropWallpaper(id)
  store.set('wallpapers', wallpapers)
}

export function dropThumbnail(meta?: WallpaperMeta): void {
  const thumbnail = meta?.customPreview
  if (thumbnail && path.dirname(thumbnail) === getThumbnailsPath()) fs.rmSync(thumbnail, { force: true })
}

// gone for every reader at once, but the file keeps the entry until the next write of the library
export function dropWallpaper(id: string): void {
  const wallpapers = store.get('wallpapers')
  forgetDuration(id)
  dropThumbnail(wallpapers[id])
  delete wallpapers[id]
}

export function upsertWallpaper(meta: WallpaperMeta, videoMayHaveChanged = true): void {
  const wallpapers = store.get('wallpapers')
  wallpapers[meta.id] = meta.engineFlags ? { ...meta, engineFlags: normalizeWallpaperFlags(meta.engineFlags) } : meta
  store.set('wallpapers', wallpapers)
  if (videoMayHaveChanged) recheckDuration(meta)
}

// updatedAt is the workshop item's timestamp, not local edits
export function updateWallpaper(id: string, patch: Partial<WallpaperMeta>): void {
  const current = getWallpaper(id)
  if (!current) throw new Error(`Wallpaper ${id} not found`)
  upsertWallpaper({ ...current, ...patch, updatedAt: current.updatedAt }, patch.file !== undefined || patch.localPath !== undefined)
}

export function countApplied(id: string): void {
  updateWallpaper(id, { appliedCount: (getWallpaper(id)?.appliedCount ?? 0) + 1, lastAppliedAt: Date.now() })
}

export function deleteWallpaper(id: string): void {
  applyWallpaperChanges({ deletes: [id] })
}
