import { setTimeout as sleep } from 'timers/promises'
import { WE_APP_ID } from '@shared/constants'
import { IpcChannels } from '@shared/ipc-channels'
import type { FavoriteFailure, FavoriteStatus, ItemVote, VotesLost } from '@shared/types'
import { getKeepVotes } from './config.service'
import { SteamListCache } from './steam-list-cache'
import { VoteChecks, type LostVote, type UserVote } from './vote-check'
import { forEachLimit, serialQueue, withTimeout } from '../utils/concurrency'
import { sendToRenderer } from '../utils/notifyWindow'
import { getLocalAccountId, isSteamOnline, isSteamRunning, steamCall, workshopCall } from './steam.service'

// vote bindings come from patches/steamworks-vote/, unpatched builds still work
function patchedApi(...methods: string[]): () => Promise<boolean> {
  let available: boolean | null = null
  return async () => {
    available ??= (await Promise.all(methods.map((method) => steamCall<boolean>('hasMethod', method)))).every(Boolean)
    return available
  }
}

const patchedVoteApiAvailable = patchedApi('workshop.voteItem', 'workshop.getUserVote')
const patchedFavoriteApiAvailable = patchedApi('workshop.addFavorite', 'workshop.removeFavorite')

async function checkUserVote(itemId: bigint): Promise<UserVote | null> {
  if (!(await patchedVoteApiAvailable())) return null
  return steamCall<UserVote>('workshop.getUserVote', itemId)
}

const USER_ITEM_TYPE = 13
const CREATION_ORDER_DESC = 1
const VOTED_UP = 2
const VOTED_DOWN = 3
const FAVORITED = 4
const PAGE_FETCH_TIMEOUT_MS = 8000
const PAGE_RETRIES = 2
const VOTE_TIMEOUT_MS = 15000

interface UserItemsPage {
  items: Array<{ publishedFileId: bigint } | null | undefined>
  returnedResults: number
  totalResults: number
}

async function getUserItemsPage(accountId: number, listType: number, page: number): Promise<UserItemsPage> {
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
      if (attempt >= PAGE_RETRIES) throw err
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

// a kept vote only gives way to the opposite one
const likedList: SteamListCache = new SteamListCache('Liked list', 'vote-cache', {
  ...listSource(VOTED_UP),
  getAccountId: followAccount,
  keep: () => getKeepVotes(),
  replaced: (id) => dislikedList.has(id)
})
const dislikedList: SteamListCache = new SteamListCache('Disliked list', 'dislike-cache', {
  ...listSource(VOTED_DOWN),
  getAccountId: followAccount,
  keep: () => getKeepVotes(),
  replaced: (id) => likedList.has(id)
})
const favoriteList = new SteamListCache('Favorites', 'favorite-cache', listSource(FAVORITED))

const WRITE_ATTEMPTS = 4
const WRITE_RETRY_BASE_MS = 1500
// Steam drops overlapping UGC writes
const WRITE_GAP_MS = 400

const queueSteamWrite = serialQueue(WRITE_GAP_MS)

async function withRetry<T>(what: string, attempt: () => Promise<T>): Promise<T> {
  let lastErr: unknown
  for (let i = 0; i < WRITE_ATTEMPTS; i++) {
    if (i > 0) await sleep(WRITE_RETRY_BASE_MS * 2 ** (i - 1))
    if (!isSteamRunning()) throw new Error(`Steam is not running - start Steam to ${what}`)
    if (!(await isSteamOnline())) throw new Error('Steam is offline - check your internet connection and try again')
    try {
      return await attempt()
    } catch (err) {
      lastErr = err
      console.warn(`[Steam] Could not ${what} (attempt ${i + 1}/${WRITE_ATTEMPTS}):`, (err as Error)?.message ?? err)
    }
  }
  throw lastErr
}

// Steam can be logged in to another account than at the last sync
async function followAccount(): Promise<number> {
  const accountId = await getLocalAccountId()
  for (const list of [likedList, dislikedList]) list.useAccount(accountId)
  return accountId
}

interface VoteFailure {
  up: boolean
  message: string
  // was listed already, so being in the list does not mean Steam has the vote
  kept?: boolean
}

const failedVotes = new Map<string, VoteFailure>()

export function getFailedVotes(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [id, failure] of failedVotes) {
    // liked elsewhere since
    if (!failure.kept && (failure.up ? likedList : dislikedList).has(id)) failedVotes.delete(id)
    else out[id] = failure.message
  }
  return out
}

function setVoteFailure(idStr: string, failure: VoteFailure | null): void {
  if (failure === null) {
    if (!failedVotes.delete(idStr)) return
  } else {
    failedVotes.set(idStr, failure)
  }
  sendToRenderer(IpcChannels.EVENT_FAILED_VOTES_CHANGED, getFailedVotes())
}

function dropSettledFailures(): void {
  const before = failedVotes.size
  const failed = getFailedVotes()
  if (failedVotes.size !== before) sendToRenderer(IpcChannels.EVENT_FAILED_VOTES_CHANGED, failed)
}

function ageText(ms: number): string {
  const minutes = Math.round(ms / 60_000)
  return minutes < 120 ? `${minutes} minutes` : `${Math.round(minutes / 60)} hours`
}

function votesLost(lost: LostVote[]): void {
  const keep = getKeepVotes()
  const gone: LostVote[] = []
  const kept: LostVote[] = []
  for (const vote of lost) {
    const { id, up, ageMs } = vote
    console.warn(`[Steam] ${up ? 'Like' : 'Dislike'} of ${id} is gone after ${ageText(ageMs)}`)
    // it can have left the list before the setting was turned on
    if (keep && (up ? likedList : dislikedList).has(id)) kept.push(vote)
    else gone.push(vote)
  }
  if (gone.length > 0) {
    likedList.drop(gone.filter(({ up }) => up).map(({ id }) => id))
    dislikedList.drop(gone.filter(({ up }) => !up).map(({ id }) => id))
    for (const { id, up, ageMs } of gone) {
      failedVotes.set(id, {
        up,
        message: `Steam accepted the ${up ? 'like' : 'dislike'}, but it was gone when checked ${ageText(ageMs)} later`
      })
    }
    sendToRenderer(IpcChannels.EVENT_FAILED_VOTES_CHANGED, getFailedVotes())
    sendToRenderer(IpcChannels.EVENT_VOTES_LOST, { ids: gone.map(({ id }) => id), kept: false } satisfies VotesLost)
  }
  if (kept.length > 0) sendToRenderer(IpcChannels.EVENT_VOTES_LOST, { ids: kept.map(({ id }) => id), kept: true } satisfies VotesLost)
}

const voteChecks = new VoteChecks(
  {
    canCheck: async () => isSteamRunning() && (await isSteamOnline().catch(() => false)),
    getAccountId: followAccount,
    getVote: (id) => readUserVote(BigInt(id))
  },
  votesLost
)

export function voteOnItemAndConfirm(itemId: bigint, voteUp: boolean): Promise<void> {
  const idStr = itemId.toString()
  return queueSteamWrite(async () => {
    let accountId: number | null
    try {
      accountId = await withRetry(voteUp ? 'like wallpapers' : 'dislike wallpapers', async () => {
        // not after the vote: Steam can no longer be asked once the window is hidden
        const account = await followAccount().catch(() => null)
        await voteOnce(itemId, voteUp)
        return account
      })
    } catch (err) {
      const msg = (err as Error)?.message ?? String(err)
      setVoteFailure(idStr, {
        up: voteUp,
        message: `${voteUp ? 'Like' : 'Dislike'} failed after ${WRITE_ATTEMPTS} attempts: ${msg}`,
        kept: getKeepVotes() && (voteUp ? likedList : dislikedList).has(idStr)
      })
      throw new Error(`Could not reach Steam to ${voteUp ? 'like' : 'dislike'} this wallpaper: ${msg}`, { cause: err })
    }
    likedList.record(idStr, voteUp)
    dislikedList.record(idStr, !voteUp)
    setVoteFailure(idStr, null)
    if (accountId !== null && (await patchedVoteApiAvailable())) voteChecks.add(idStr, voteUp, accountId)
  })
}

// unpatched: success once enqueued, steamworks.js consumes the call result first
async function voteOnce(itemId: bigint, voteUp: boolean): Promise<void> {
  if (await patchedVoteApiAvailable()) {
    await withTimeout(steamCall('workshop.voteItem', itemId, voteUp), VOTE_TIMEOUT_MS, 'Vote')
  } else {
    await steamCall<bigint>('voteRaw', itemId, voteUp)
  }
}

export function getVotedUpItemIds(): Promise<string[]> {
  return Promise.resolve(likedList.list())
}

export function getVotedDownItemIds(): string[] {
  return dislikedList.list()
}

function readUserVote(itemId: bigint): Promise<UserVote | null> {
  return withTimeout(checkUserVote(itemId), PAGE_FETCH_TIMEOUT_MS, 'getUserVote').catch((err: unknown) => {
    console.warn('[Steam] Per-item vote check failed:', err instanceof Error ? err.message : err)
    return null
  })
}

export async function refreshItemVote(itemId: bigint): Promise<ItemVote | null> {
  if (!isSteamRunning() || !(await isSteamOnline().catch(() => false))) return null
  const result = await readUserVote(itemId)
  if (!result) return null
  const id = itemId.toString()
  if (result.votedUp || result.votedDown) voteChecks.recheck(id)
  await followAccount().catch(() => null)
  const failure = failedVotes.get(id)
  if (failure && (failure.up ? result.votedUp : result.votedDown)) setVoteFailure(id, null)
  return {
    disliked: dislikedList.applyCheck(id, result.votedDown, result.votedUp),
    liked: likedList.applyCheck(id, result.votedUp, result.votedDown)
  }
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

export function getFavoriteStatus(): FavoriteStatus {
  const failed: Record<string, FavoriteFailure> = {}
  for (const [id, failure] of failedFavorites) {
    // already as intended, e.g. changed on the website
    if (favoriteList.has(id) === failure.add) failedFavorites.delete(id)
    else failed[id] = failure
  }
  return { failed, checking: favoriteList.unverified() }
}

function favoriteStatusChanged(): void {
  sendToRenderer(IpcChannels.EVENT_FAVORITE_STATUS_CHANGED, getFavoriteStatus())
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

export function setFavorite(itemId: bigint, add: boolean): Promise<void> {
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
  })
}

export function getFavoriteItemIds(): string[] {
  return favoriteList.list()
}

const SYNC_CHECK_INTERVAL_MS = 10 * 60 * 1000
const SYNC_STARTUP_DELAY_MS = 20 * 1000
const VOTE_CHECK_INTERVAL_MS = 60 * 1000
let listSyncTimer: ReturnType<typeof setInterval> | null = null

export function startUserListSync(): void {
  if (listSyncTimer) return
  likedList.onChange((ids) => {
    sendToRenderer(IpcChannels.EVENT_VOTED_IDS_CHANGED, ids)
    dropSettledFailures()
  })
  dislikedList.onChange((ids) => {
    sendToRenderer(IpcChannels.EVENT_DISLIKED_IDS_CHANGED, ids)
    dropSettledFailures()
  })
  favoriteList.onChange((ids) => {
    sendToRenderer(IpcChannels.EVENT_FAVORITE_IDS_CHANGED, ids)
    if (failedFavorites.size > 0) favoriteStatusChanged()
  })
  const tick = (): void => {
    likedList.maybeSync()
    dislikedList.maybeSync()
    favoriteList.maybeSync()
  }
  setTimeout(tick, SYNC_STARTUP_DELAY_MS)
  listSyncTimer = setInterval(tick, SYNC_CHECK_INTERVAL_MS)
  setInterval(() => {
    voteChecks.run().catch((err: unknown) => { console.warn('[Steam] Vote check failed:', err instanceof Error ? err.message : err) })
  }, VOTE_CHECK_INTERVAL_MS)
}

