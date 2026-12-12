import { WE_APP_ID } from '@shared/constants'
import { CodedError } from '@shared/ipcError'
import type {
  WorkshopQueryParams,
  WorkshopQueryResult,
  WorkshopItem,
  CreatorWorkshopQueryParams
} from '@shared/types'
import type { workshop } from 'steamworks.js/client'
import { app } from 'electron'
import { openCacheStore, type CacheStore } from '../utils/safeStore'
import { workshopCall, getSubscribedItems, getLocalAccountId } from './steam.service'

type SteamWorkshopItem = workshop.WorkshopItem
type WorkshopPage = workshop.WorkshopPaginatedResult

const QUERY_TYPE_MAP: Record<string, number> = {
  RankedByVote: 0,
  RankedByPublicationDate: 1,
  RankedByTrend: 3,
  RankedByTotalUniqueSubscriptions: 12,
  RankedByTextSearch: 11,
  RankedByLastUpdatedDate: 19
}

const SOURCE_QUERY_TYPE: Record<'friendsFavorites' | 'friendsCreated' | 'followed', number> = {
  friendsFavorites: 4,
  friendsCreated: 5,
  followed: 7
}

const USER_LIST_ORDER_MAP: Record<string, number> = {
  RankedByVote: 5,
  RankedByPublicationDate: 1,
  RankedByTrend: 1,
  RankedByTotalUniqueSubscriptions: 4,
  RankedByTextSearch: 1,
  RankedByLastUpdatedDate: 3
}

export async function queryWorkshop(params: WorkshopQueryParams): Promise<WorkshopQueryResult> {
  const appId = params.appId ?? WE_APP_ID
  const page = params.page ?? 1
  if (params.source === 'subscribed') {
    return queryUserList(await getLocalAccountId(), 5, params)
  }
  const queryType =
    params.source && params.source !== 'all'
      ? SOURCE_QUERY_TYPE[params.source]
      : (QUERY_TYPE_MAP[params.queryType ?? 'RankedByPublicationDate'] ?? 1)

  const result = await workshopCall<WorkshopPage>(
    'getAllItems',
    page,
    queryType,
    13,
    appId,
    appId,
    {
      ...queryConfig(params),
      rankedByTrendDays: queryType === QUERY_TYPE_MAP.RankedByTrend ? params.trendDays : undefined,
      timeCreatedStart: params.createdStart,
      timeCreatedEnd: params.createdEnd
    }
  )

  return toQueryResult(result, page)
}

export async function getWorkshopItem(publishedFileId: string): Promise<WorkshopItem | null> {
  let item: SteamWorkshopItem | null
  try {
    item = await workshopCall<SteamWorkshopItem | null>('getItem', BigInt(publishedFileId), {
      includeLongDescription: true
    })
  } catch {
    // an id Steam can no longer resolve (taken down, banned) throws here instead of returning null like getItems()
    return null
  }
  if (!item) return null

  const subscribedSet = new Set(await getSubscribedItems())
  const transformed = transformItem(item, subscribedSet)
  await attachFileSizes([transformed])
  return transformed
}

export function queryPublishedBy(accountId: number, page: number): Promise<WorkshopQueryResult> {
  return queryUserList(accountId, 0, { page })
}

export async function queryWorkshopByCreator(
  creatorSteamId: string,
  params: CreatorWorkshopQueryParams = {}
): Promise<WorkshopQueryResult> {
  const accountId = Number(BigInt(creatorSteamId) & 0xffffffffn)
  return queryUserList(accountId, 0, params)
}

async function queryUserList(
  accountId: number,
  listType: number,
  params: CreatorWorkshopQueryParams
): Promise<WorkshopQueryResult> {
  const page = params.page ?? 1
  const sortOrder = USER_LIST_ORDER_MAP[params.queryType ?? 'RankedByPublicationDate'] ?? 1

  const result = await workshopCall<WorkshopPage>(
    'getUserItems',
    page,
    accountId,
    listType,
    13,
    sortOrder,
    { consumer: WE_APP_ID },
    queryConfig(params)
  )

  return toQueryResult(result, page)
}

function queryConfig(params: CreatorWorkshopQueryParams): workshop.WorkshopItemQueryConfig {
  return {
    searchText: params.searchText,
    requiredTags: params.tags,
    excludedTags: params.excludedTags,
    includeLongDescription: true
  }
}

async function toQueryResult(result: WorkshopPage, page: number): Promise<WorkshopQueryResult> {
  const subscribedSet = new Set(await getSubscribedItems())
  const items = result.items.filter(Boolean).map((item) => transformItem(item!, subscribedSet))
  await attachFileSizes(items)
  return { items, page, totalResults: result.totalResults }
}

// A details query only fetches its first result page, and Steam pages those at 50 items -
// anything past that in a single getItems() call silently comes back missing.
const DETAILS_QUERY_BATCH = 50

async function getItemsBatched(publishedFileIds: string[]) {
  const items: SteamWorkshopItem[] = []
  for (let i = 0; i < publishedFileIds.length; i += DETAILS_QUERY_BATCH) {
    const batch = publishedFileIds.slice(i, i + DETAILS_QUERY_BATCH)
    const result = await workshopCall<workshop.WorkshopItemsResult>('getItems', batch.map((id) => BigInt(id)))
    for (const item of result.items) {
      if (item) items.push(item)
    }
  }
  return items
}

export async function isWallpaperEngineItem(publishedFileId: string): Promise<boolean> {
  const [item] = await getItemsBatched([publishedFileId])
  return !!item && (item.consumerAppId === undefined || item.consumerAppId === WE_APP_ID)
}

export interface WorkshopDetails {
  timeUpdated: number
  // includes type and age rating, so items without a local project.json can still be classified
  tags: string[]
  authorSteamId: string
}

// One details query serves everything the library backfills (update time, live tags, author),
// ids Steam no longer resolves are simply missing from the map
export async function getWorkshopDetails(publishedFileIds: string[]): Promise<Map<string, WorkshopDetails>> {
  const map = new Map<string, WorkshopDetails>()
  if (publishedFileIds.length === 0) return map

  for (const item of await getItemsBatched(publishedFileIds)) {
    map.set(item.publishedFileId.toString(), {
      timeUpdated: item.timeUpdated,
      tags: item.tags ?? [],
      authorSteamId: item.owner.steamId64.toString()
    })
  }
  return map
}

// ids missing from the result are unavailable; a request error propagates so the caller doesn't read it as "all clear"
export async function getUnavailableWorkshopItems(publishedFileIds: string[]): Promise<Set<string>> {
  const details = await getWorkshopDetails(publishedFileIds)
  return new Set(publishedFileIds.filter((id) => !details.has(id)))
}

// steamworks.js doesn't map the file size field; Steam's public web API has the figure shown on the Workshop page.
interface SizeEntry {
  size: number
  updated: number
}

const FILE_SIZE_BATCH = 100
const FILE_SIZE_TIMEOUT_MS = 15_000
const FILE_SIZE_MAX_ENTRIES = 30_000
const FILE_SIZE_PERSIST_DELAY_MS = 5000
const FILE_SIZE_COOLDOWN_BASE_MS = 2 * 60_000
const FILE_SIZE_COOLDOWN_MAX_MS = 30 * 60_000
const FILE_SIZE_FAIL_TTL_MS = 60_000

// pairs in insertion order: a plain object would list numeric ids in ascending order instead
let sizeStore: CacheStore<{ sizes: [string, SizeEntry][] }> | null = null
let fileSizeCache: Map<string, SizeEntry> | null = null
let sizePersistTimer: ReturnType<typeof setTimeout> | null = null
let sizesDirty = false
let quitHooked = false
let sizeCooldownUntil = 0
let sizeCooldownMs = 0
const sizeFailedAt = new Map<string, number>()

class FileSizeThrottledError extends CodedError {
  constructor() {
    super('throttled')
  }
}

function sizeEntries(): Map<string, SizeEntry> {
  if (!fileSizeCache) {
    sizeStore = openCacheStore<{ sizes: [string, SizeEntry][] }>({ name: 'file-size-cache', defaults: { sizes: [] } })
    const saved = sizeStore.get('sizes')
    const valid = Array.isArray(saved)
      ? saved.filter((entry) => Array.isArray(entry) && typeof entry[0] === 'string' && !!entry[1] && typeof entry[1] === 'object')
      : []
    fileSizeCache = new Map(valid)
    if (!quitHooked) {
      quitHooked = true
      app.on('will-quit', flushFileSizes)
    }
  }
  return fileSizeCache
}

function flushFileSizes(): void {
  if (sizePersistTimer) {
    clearTimeout(sizePersistTimer)
    sizePersistTimer = null
  }
  if (!fileSizeCache || !sizeStore || !sizesDirty) return
  sizesDirty = false
  while (fileSizeCache.size > FILE_SIZE_MAX_ENTRIES) {
    fileSizeCache.delete(fileSizeCache.keys().next().value as string)
  }
  sizeStore.set('sizes', [...fileSizeCache])
}

function persistFileSizes(): void {
  sizesDirty = true
  if (sizePersistTimer) return
  sizePersistTimer = setTimeout(flushFileSizes, FILE_SIZE_PERSIST_DELAY_MS)
}

function startFileSizeCooldown(retryAfterSeconds: number): void {
  sizeCooldownMs =
    retryAfterSeconds > 0
      ? Math.min(retryAfterSeconds * 1000, FILE_SIZE_COOLDOWN_MAX_MS)
      : Math.min(sizeCooldownMs ? sizeCooldownMs * 2 : FILE_SIZE_COOLDOWN_BASE_MS, FILE_SIZE_COOLDOWN_MAX_MS)
  sizeCooldownUntil = Date.now() + sizeCooldownMs
}

async function fetchFileSizesBatch(items: WorkshopItem[]): Promise<void> {
  if (items.length === 0) return
  const body = new URLSearchParams({ itemcount: String(items.length) })
  items.forEach((item, i) => { body.set(`publishedfileids[${i}]`, item.publishedFileId) })

  const res = await fetch('https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/', {
    method: 'POST',
    body,
    signal: AbortSignal.timeout(FILE_SIZE_TIMEOUT_MS)
  })
  if (res.status === 429) {
    startFileSizeCooldown(Number(res.headers.get('retry-after')))
    throw new FileSizeThrottledError()
  }
  if (!res.ok) throw new Error(`file sizes: HTTP ${res.status}`)
  const data = (await res.json()) as { response?: { publishedfiledetails?: ({ publishedfileid?: string; file_size?: string | number | null } | null)[] } } | null
  const details = data?.response?.publishedfiledetails ?? []
  const updated = new Map(items.map((i) => [i.publishedFileId, i.timeUpdated]))
  const cache = sizeEntries()
  const answered = new Set<string>()
  for (const d of details) {
    if (d?.publishedfileid && d.file_size != null) {
      cache.delete(d.publishedfileid)
      cache.set(d.publishedfileid, { size: Number(d.file_size), updated: updated.get(d.publishedfileid) ?? 0 })
      answered.add(d.publishedfileid)
    }
  }
  for (const id of updated.keys()) if (!answered.has(id)) sizeFailedAt.set(id, Date.now())
  sizeCooldownMs = 0
  persistFileSizes()
}

function itemsNeedingSize(items: WorkshopItem[], cache: Map<string, SizeEntry>, now: number): WorkshopItem[] {
  const wanted = new Map<string, WorkshopItem>()
  for (const item of items) {
    const known = cache.get(item.publishedFileId)
    if (known && known.updated === item.timeUpdated) continue
    const failedAt = sizeFailedAt.get(item.publishedFileId)
    if (failedAt !== undefined) {
      if (now - failedAt < FILE_SIZE_FAIL_TTL_MS) continue
      sizeFailedAt.delete(item.publishedFileId)
    }
    wanted.set(item.publishedFileId, item)
  }
  return [...wanted.values()]
}

async function fetchMissingSizes(uncached: WorkshopItem[]): Promise<void> {
  for (let i = 0; i < uncached.length; i += FILE_SIZE_BATCH) {
    const batch = uncached.slice(i, i + FILE_SIZE_BATCH)
    try {
      await fetchFileSizesBatch(batch)
    } catch (err) {
      if (err instanceof FileSizeThrottledError) {
        console.warn(`[Workshop] File size lookups are rate limited, pausing for ${Math.round(sizeCooldownMs / 1000)}s`)
      } else {
        console.warn('[Workshop] Failed to fetch file sizes:', err)
        for (const item of batch) sizeFailedAt.set(item.publishedFileId, Date.now())
      }
      return
    }
  }
}

async function attachFileSizes(items: WorkshopItem[]): Promise<void> {
  const cache = sizeEntries()
  const now = Date.now()
  const uncached = itemsNeedingSize(items, cache, now)
  if (uncached.length > 0 && now >= sizeCooldownUntil) await fetchMissingSizes(uncached)
  for (const item of items) {
    const known = cache.get(item.publishedFileId)
    if (known) item.fileSize = known.size
  }
}

function transformItem(
  item: SteamWorkshopItem,
  subscribedSet: Set<string>
): WorkshopItem {
  return {
    publishedFileId: item.publishedFileId.toString(),
    title: item.title,
    description: item.description,
    previewUrl: item.previewUrl ?? '',
    creatorSteamId: item.owner.steamId64.toString(),
    tags: item.tags ?? [],
    timeCreated: item.timeCreated,
    timeUpdated: item.timeUpdated,
    subscriptions: Number(item.statistics?.numSubscriptions ?? 0),
    upvotes: item.numUpvotes,
    downvotes: item.numDownvotes,
    isSubscribed: subscribedSet.has(item.publishedFileId.toString())
  }
}
