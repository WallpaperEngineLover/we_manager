import * as fs from 'fs'
import { openCacheStore } from './safeStore'
import { findWallpaperVideoFileAsync, getVideoProbe, forgetVideoProbe, type VideoProbe } from './video'
import { forEachLimit } from './concurrency'
import type { WallpaperMeta } from '@shared/types'

interface Entry {
  file: string
  mtimeMs: number
  size: number
  duration: number
  // empty when ffprobe named none, undefined in entries written before the codec was kept
  codec?: string
}

type Probed = Pick<WallpaperMeta, 'id' | 'type' | 'localPath' | 'file' | 'downloading'>

const MAX_PROBES = 4

const store = openCacheStore<{ entries: Record<string, Entry> }>({ name: 'video-duration-cache', defaults: { entries: {} } })

let entries: Record<string, Entry> | null = null
let saveTimer: ReturnType<typeof setTimeout> | undefined
let dirty = false
// a failed probe can be a missing ffprobe or a sleeping disk, so it is only trusted for a while
const UNREADABLE_RETRY_MS = 10 * 60 * 1000
const unreadable = new Map<string, { signature: string; at: number }>()
let activeProbes = 0
const waitingProbes: (() => void)[] = []

function load(): Record<string, Entry> {
  entries ??= store.get('entries') ?? {}
  return entries
}

function scheduleSave(): void {
  dirty = true
  saveTimer ??= setTimeout(flushDurationCache, 2000)
}

export function flushDurationCache(): void {
  clearTimeout(saveTimer)
  saveTimer = undefined
  if (!entries || !dirty) return
  dirty = false
  try {
    store.set('entries', entries)
  } catch (err) {
    console.warn('[Duration] Could not save the video length cache:', err)
  }
}

export function cachedDuration(id: string): number | undefined {
  return load()[id]?.duration
}

export function cachedCodec(id: string): string | undefined {
  return load()[id]?.codec || undefined
}

export function retryUnreadableDurations(): void {
  unreadable.clear()
}

function stillUnreadable(id: string, signature: string): boolean {
  const failed = unreadable.get(id)
  if (!failed) return false
  if (Date.now() - failed.at >= UNREADABLE_RETRY_MS) {
    unreadable.delete(id)
    return false
  }
  return failed.signature === signature
}

export function forgetDuration(id: string): void {
  unreadable.delete(id)
  if (!(id in load())) return
  delete load()[id]
  scheduleSave()
}

export function pruneDurations(keep: ReadonlySet<string>): void {
  for (const id of Object.keys(load())) {
    if (!keep.has(id)) forgetDuration(id)
  }
  for (const id of unreadable.keys()) {
    if (!keep.has(id)) unreadable.delete(id)
  }
}

function dropEntry(id: string): boolean {
  const had = id in load()
  forgetDuration(id)
  return had
}

async function probe(file: string): Promise<VideoProbe | undefined> {
  if (activeProbes < MAX_PROBES) activeProbes++
  else await new Promise<void>((resolve) => waitingProbes.push(resolve))
  try {
    return await getVideoProbe(file)
  } finally {
    const next = waitingProbes.shift()
    if (next) next()
    else activeProbes--
  }
}

const revalidating = new Map<string, { run: Promise<boolean>; onlyKnown: boolean }>()

export function revalidateDuration(w: Probed, onlyKnown = false): Promise<boolean> {
  const running = revalidating.get(w.id)
  if (running) {
    // a run that skips unknown videos does not answer a request that wants them probed
    if (!running.onlyKnown || onlyKnown) return running.run
    return running.run.then((changed) => revalidateDuration(w, onlyKnown).then((again) => changed || again))
  }
  const run = revalidate(w, onlyKnown).finally(() => revalidating.delete(w.id))
  revalidating.set(w.id, { run, onlyKnown })
  return run
}

async function revalidate(w: Probed, onlyKnown: boolean): Promise<boolean> {
  const all = load()
  if (w.downloading || (onlyKnown && !(w.id in all))) return false
  const video = w.type === 'video' && w.localPath ? await findWallpaperVideoFileAsync(w.localPath, w.file) : undefined
  const stat = video ? await fs.promises.stat(video).catch(() => null) : null
  if (!video || !stat) return dropEntry(w.id)

  const known = all[w.id]
  if (known && known.codec !== undefined && known.file === video && known.mtimeMs === stat.mtimeMs && known.size === stat.size) return false
  const signature = `${video}|${stat.mtimeMs}|${stat.size}`
  if (!known && stillUnreadable(w.id, signature)) return false

  forgetVideoProbe(video)
  const probed = await probe(video)
  if (probed === undefined) {
    const dropped = dropEntry(w.id)
    unreadable.set(w.id, { signature, at: Date.now() })
    return dropped
  }
  unreadable.delete(w.id)
  all[w.id] = { file: video, mtimeMs: stat.mtimeMs, size: stat.size, duration: probed.duration, codec: probed.codec ?? '' }
  scheduleSave()
  return true
}

export async function fillMissingDurations(wallpapers: Probed[], onLearned?: () => void, shouldStop?: () => boolean): Promise<boolean> {
  const all = load()
  const pending = wallpapers.filter((w) => w.type === 'video' && !!w.localPath && all[w.id]?.codec === undefined && !w.downloading)
  let changed = false
  await forEachLimit(pending, MAX_PROBES, async (w) => {
    if (shouldStop?.()) return
    if (await revalidateDuration(w).catch(() => false)) {
      changed = true
      onLearned?.()
    }
  })
  return changed
}
