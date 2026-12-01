import { setTimeout as sleep } from 'timers/promises'
import { WE_APP_ID } from '@shared/constants'
import type { FavoriteFailure, FavoriteStatus } from '@shared/types'
import { SteamListCache } from './steam-list-cache'
import { forEachLimit, serialQueue } from '../utils/concurrency'
import { getLocalAccountId, isSteamOnline, isSteamRunning, steamCall, withTimeout, workshopCall } from './steam.service'

// vote bindings come from patches/steamworks-vote/, unpatched builds still work
let hasPatchedVoteApi: boolean | null = null

async function patchedVoteApiAvailable(): Promise<boolean> {
  if (hasPatchedVoteApi === null) {
    const [vote, check] = await Promise.all([
      steamCall<boolean>('hasMethod', 'workshop.voteItem'),
      steamCall<boolean>('hasMethod', 'workshop.getUserVote')
    ])
    hasPatchedVoteApi = vote && check
  }
  return hasPatchedVoteApi
}

async function checkUserVote(
  itemId: bigint
): Promise<{ votedUp: boolean; votedDown: boolean } | null> {
  if (!(await patchedVoteApiAvailable())) return null
  const result = await steamCall<{ votedUp: boolean; votedDown: boolean }>('workshop.getUserVote', itemId)
  return { votedUp: result.votedUp, votedDown: result.votedDown }
}

function voteOnItem(itemId: bigint, voteUp: boolean): Promise<bigint> {
  return steamCall<bigint>('voteRaw', itemId, voteUp)
}

const USER_ITEM_TYPE = 13
const CREATION_ORDER_DESC = 1
const VOTED_UP = 2
const VOTED_DOWN = 3
const FAVORITED = 4
const PAGE_FETCH_TIMEOUT_MS = 8000
const VOTE_TIMEOUT_MS = 15000

interface UserItemsPage {
  items: Array<{ publishedFileId: bigint } | null | undefined>
  returnedResults: number
  totalResults: number
}

async function getUserItemsPage(
  accountId: number,
  listType: number,
  page: number,
  retries = 2
): Promise<UserItemsPage> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await withTimeout(
        workshopCall<UserItemsPage>(
          'getUserItems', page, accountId, listType, USER_ITEM_TYPE, CREATION_ORDER_DESC, { consumer: WE_APP_ID }
        ),
        PAGE_FETCH_TIMEOUT_MS,
        `getUserItems page ${page}`
      )
    } catch (err) {
      if (attempt >= retries) throw err
      await sleep(300 * (attempt + 1))
    }
  }
}

const VOTE_FETCH_CONCURRENCY = 3
const PAGE_PACING_MS = 150

// lists sort by publish date, not vote date, so a full list means crawling all of it
async function fetchUserList(
  accountId: number,
  listType: number,
  onPage: (ids: string[]) => void
): Promise<Set<string>> {
  const ids = new Set<string>()
  const take = (items: Array<{ publishedFileId: bigint } | null | undefined>): void => {
    const pageIds: string[] = []
    for (const item of items) if (item) pageIds.push(item.publishedFileId.toString())
    for (const id of pageIds) ids.add(id)
    onPage(pageIds)
  }

  const first = await getUserItemsPage(accountId, listType, 1)
  take(first.items)

  const pageSize = first.returnedResults
  if (pageSize <= 0 || ids.size >= first.totalResults) return ids

  const totalPages = Math.ceil(first.totalResults / pageSize)
  const remainingPages = Array.from({ length: Math.max(0, totalPages - 1) }, (_, i) => i + 2)
  await forEachLimit(remainingPages, VOTE_FETCH_CONCURRENCY, async (page) => {
    const r = await getUserItemsPage(accountId, listType, page)
    take(r.items)
    await sleep(PAGE_PACING_MS)
  })

  return ids
}

function listSource(listType: number) {
  return {
    canSync: isSteamRunning,
    getAccountId: getLocalAccountId,
    crawl: (accountId: number, onPage: (ids: string[]) => void) => fetchUserList(accountId, listType, onPage)
  }
}

const likedList = new SteamListCache('Liked list', 'vote-cache', listSource(VOTED_UP))
const dislikedList = new SteamListCache('Disliked list', 'dislike-cache', listSource(VOTED_DOWN))
const favoriteList = new SteamListCache('Favorites', 'favorite-cache', listSource(FAVORITED))

const WRITE_ATTEMPTS = 4
const WRITE_RETRY_BASE_MS = 1500
// Steam drops overlapping UGC writes
const WRITE_GAP_MS = 400

const queueSteamWrite = serialQueue(WRITE_GAP_MS)

async function withRetry(what: string, attempt: () => Promise<void>): Promise<void> {
  let lastErr: unknown
  for (let i = 0; i < WRITE_ATTEMPTS; i++) {
    if (i > 0) await sleep(WRITE_RETRY_BASE_MS * 2 ** (i - 1))
    if (!isSteamRunning()) throw new Error(`Steam is not running - start Steam to ${what}`)
    if (!(await isSteamOnline())) throw new Error('Steam is offline - check your internet connection and try again')
    try {
      await attempt()
      return
    } catch (err) {
      lastErr = err
      console.warn(`[Steam] Could not ${what} (attempt ${i + 1}/${WRITE_ATTEMPTS}):`, (err as Error)?.message ?? err)
    }
  }
  throw lastErr
}

const failedVotes = new Map<string, { up: boolean; message: string }>()
let failedVotesChangeListener: ((failed: Record<string, string>) => void) | null = null

export function getFailedVotes(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [id, failure] of failedVotes) {
    // liked elsewhere since
    if ((failure.up ? likedList : dislikedList).has(id)) failedVotes.delete(id)
    else out[id] = failure.message
  }
  return out
}

export function onFailedVotesChange(cb: (failed: Record<string, string>) => void): void {
  failedVotesChangeListener = cb
}

function setVoteFailure(idStr: string, failure: { up: boolean; message: string } | null): void {
  if (failure === null) {
    if (!failedVotes.delete(idStr)) return
  } else {
    failedVotes.set(idStr, failure)
  }
  failedVotesChangeListener?.(getFailedVotes())
}

export function voteOnItemAndConfirm(itemId: bigint, voteUp: boolean): Promise<boolean> {
  const idStr = itemId.toString()
  return queueSteamWrite(async () => {
    try {
      await withRetry(voteUp ? 'like wallpapers' : 'dislike wallpapers', () => voteOnce(itemId, voteUp))
    } catch (err) {
      const msg = (err as Error)?.message ?? String(err)
      setVoteFailure(idStr, {
        up: voteUp,
        message: `${voteUp ? 'Like' : 'Dislike'} failed after ${WRITE_ATTEMPTS} attempts: ${msg}`
      })
      throw new Error(`Could not reach Steam to ${voteUp ? 'like' : 'dislike'} this wallpaper: ${msg}`, { cause: err })
    }
    setVoteFailure(idStr, null)
    likedList.record(idStr, voteUp)
    dislikedList.record(idStr, !voteUp)
    return true
  })
}

// unpatched: success once enqueued, steamworks.js consumes the call result first
async function voteOnce(itemId: bigint, voteUp: boolean): Promise<void> {
  if (await patchedVoteApiAvailable()) {
    await withTimeout(steamCall('workshop.voteItem', itemId, voteUp), VOTE_TIMEOUT_MS, 'Vote')
  } else {
    await voteOnItem(itemId, voteUp)
  }
}

export function getVotedUpItemIds(): Promise<string[]> {
  return Promise.resolve(likedList.list())
}

export function getVotedDownItemIds(): string[] {
  return dislikedList.list()
}

export async function refreshItemVote(itemId: bigint): Promise<boolean | null> {
  if (!isSteamRunning() || !(await isSteamOnline().catch(() => false))) return null
  const result = await withTimeout(checkUserVote(itemId), PAGE_FETCH_TIMEOUT_MS, 'getUserVote').catch((err: unknown) => {
    console.warn('[Steam] Per-item vote check failed:', err instanceof Error ? err.message : err)
    return null
  })
  if (!result) return null
  dislikedList.applyCheck(itemId.toString(), result.votedDown)
  return likedList.applyCheck(itemId.toString(), result.votedUp)
}

let hasPatchedFavoriteApi: boolean | null = null

async function patchedFavoriteApiAvailable(): Promise<boolean> {
  if (hasPatchedFavoriteApi === null) {
    const [add, remove] = await Promise.all([
      steamCall<boolean>('hasMethod', 'workshop.addFavorite'),
      steamCall<boolean>('hasMethod', 'workshop.removeFavorite')
    ])
    hasPatchedFavoriteApi = add && remove
  }
  return hasPatchedFavoriteApi
}

// favorites belong to WE's app id, even when connected as Spacewar
async function favoriteOnce(itemId: bigint, add: boolean): Promise<void> {
  if (await patchedFavoriteApiAvailable()) {
    const method = add ? 'workshop.addFavorite' : 'workshop.removeFavorite'
    await withTimeout(steamCall(method, WE_APP_ID, itemId), VOTE_TIMEOUT_MS, 'Favorite')
  } else {
    await steamCall<bigint>('favoriteRaw', WE_APP_ID, itemId, add)
  }
}

const failedFavorites = new Map<string, FavoriteFailure>()
let favoriteStatusListener: ((status: FavoriteStatus) => void) | null = null

export function getFavoriteStatus(): FavoriteStatus {
  const failed: Record<string, FavoriteFailure> = {}
  for (const [id, failure] of failedFavorites) {
    // already as intended, e.g. changed on the website
    if (favoriteList.has(id) === failure.add) failedFavorites.delete(id)
    else failed[id] = failure
  }
  return { failed, checking: favoriteList.unverified() }
}

export function onFavoriteStatusChange(cb: (status: FavoriteStatus) => void): void {
  favoriteStatusListener = cb
}

function favoriteStatusChanged(): void {
  favoriteStatusListener?.(getFavoriteStatus())
}

favoriteList.onVerified((id, add, confirmed) => {
  if (confirmed) {
    failedFavorites.delete(id)
  } else {
    console.warn(`[Steam] Favorites list still ${add ? 'misses' : 'has'} ${id}, the change didn't stick`)
    failedFavorites.set(id, {
      add,
      readBack: true,
      message: `Steam accepted the ${add ? 'favorite' : 'removal'}, but your favorites list still ${add ? "doesn't show" : 'shows'} this wallpaper 15 minutes later`
    })
  }
  favoriteStatusChanged()
})

export function setFavorite(itemId: bigint, add: boolean): Promise<boolean> {
  const idStr = itemId.toString()
  return queueSteamWrite(async () => {
    try {
      await withRetry(add ? 'add favorites' : 'remove favorites', () => favoriteOnce(itemId, add))
    } catch (err) {
      const msg = (err as Error)?.message ?? String(err)
      failedFavorites.set(idStr, {
        add,
        readBack: false,
        message: `${add ? 'Adding to' : 'Removing from'} favorites failed after ${WRITE_ATTEMPTS} attempts: ${msg}`
      })
      favoriteStatusChanged()
      throw new Error(`Could not reach Steam to ${add ? 'favorite' : 'unfavorite'} this wallpaper: ${msg}`, { cause: err })
    }
    failedFavorites.delete(idStr)
    favoriteList.record(idStr, add)
    favoriteStatusChanged()
    return true
  })
}

export function getFavoriteItemIds(): string[] {
  return favoriteList.list()
}

const SYNC_CHECK_INTERVAL_MS = 10 * 60 * 1000
const SYNC_STARTUP_DELAY_MS = 20 * 1000
let listSyncTimer: ReturnType<typeof setInterval> | null = null

export function startUserListSync(listeners: {
  onLikedChange: (ids: string[]) => void
  onDislikedChange: (ids: string[]) => void
  onFavoritesChange: (ids: string[]) => void
}): void {
  likedList.onChange(listeners.onLikedChange)
  dislikedList.onChange(listeners.onDislikedChange)
  favoriteList.onChange((ids) => {
    listeners.onFavoritesChange(ids)
    if (failedFavorites.size > 0) favoriteStatusChanged()
  })
  if (listSyncTimer) return
  const tick = (): void => {
    likedList.maybeSync()
    dislikedList.maybeSync()
    favoriteList.maybeSync()
  }
  setTimeout(tick, SYNC_STARTUP_DELAY_MS)
  listSyncTimer = setInterval(tick, SYNC_CHECK_INTERVAL_MS)
}

