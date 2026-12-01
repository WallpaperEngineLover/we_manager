import { setTimeout as sleep } from 'timers/promises'
import type { WorkshopAuthorInfo } from '@shared/types'
import { CodedError } from '@shared/ipcError'
import { openStore } from '../utils/safeStore'
import { serialQueue } from '../utils/concurrency'

// steamworks.js only knows the player and friends, read the public profile XML
type CachedAuthor = WorkshopAuthorInfo & { fetchedAt?: number }

const AUTHOR_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000
let authorStore: ReturnType<typeof openStore<{ authors: Record<string, CachedAuthor> }>> | null = null

function authorInfoCache(): ReturnType<typeof openStore<{ authors: Record<string, CachedAuthor> }>> {
  authorStore ??= openStore<{ authors: Record<string, CachedAuthor> }>({ name: 'author-cache', defaults: { authors: {} } })
  return authorStore
}
const PROFILE_FETCH_TIMEOUT_MS = 15_000

const authorInfoInflight = new Map<string, Promise<WorkshopAuthorInfo | null>>()

const PROFILE_COOLDOWN_BASE_MS = 5 * 60_000
const PROFILE_COOLDOWN_MAX_MS = 60 * 60_000
const PROFILE_FAIL_TTL_MS = 60_000
let profileCooldownUntil = 0
let profileCooldownMs = 0
const profileFailedAt = new Map<string, number>()

class ProfileThrottledError extends CodedError {
  constructor() {
    super('throttled')
  }
}

function startProfileCooldown(retryAfterSeconds: number): void {
  profileCooldownMs =
    retryAfterSeconds > 0
      ? Math.min(retryAfterSeconds * 1000, PROFILE_COOLDOWN_MAX_MS)
      : Math.min(profileCooldownMs ? profileCooldownMs * 2 : PROFILE_COOLDOWN_BASE_MS, PROFILE_COOLDOWN_MAX_MS)
  profileCooldownUntil = Date.now() + profileCooldownMs
}

export function resetAuthorThrottle(): void {
  profileCooldownUntil = 0
  profileCooldownMs = 0
  profileFailedAt.clear()
}

// null = no profile for now (Steam is rate limiting, or the lookup failed a moment ago), the UI shows the SteamID
export function getAuthorInfo(steamId: string): Promise<WorkshopAuthorInfo | null> {
  const cached = authorInfoCache().get('authors')[steamId]
  if (cached?.fetchedAt && Date.now() - cached.fetchedAt < AUTHOR_CACHE_TTL_MS) return Promise.resolve(cached)
  if (Date.now() < profileCooldownUntil) return Promise.resolve(cached ?? null)
  const failedAt = profileFailedAt.get(steamId)
  if (failedAt !== undefined && Date.now() - failedAt < PROFILE_FAIL_TTL_MS) return Promise.resolve(cached ?? null)
  let pending = authorInfoInflight.get(steamId)
  if (!pending) {
    pending = queueProfileFetch(steamId)
      .catch((err: unknown) => {
        if (err instanceof ProfileThrottledError) return cached ?? null
        profileFailedAt.set(steamId, Date.now())
        if (cached) return cached
        throw err
      })
      .finally(() => authorInfoInflight.delete(steamId))
    authorInfoInflight.set(steamId, pending)
  }
  return pending
}

const PROFILE_GAP_MS = 1000
const inProfileQueue = serialQueue()

function queueProfileFetch(steamId: string): Promise<WorkshopAuthorInfo> {
  return inProfileQueue(async () => {
    if (Date.now() < profileCooldownUntil) throw new ProfileThrottledError()
    try {
      return await fetchAuthorInfo(steamId)
    } finally {
      await sleep(PROFILE_GAP_MS)
    }
  })
}

async function fetchAuthorInfo(steamId: string): Promise<WorkshopAuthorInfo> {
  const url = `https://steamcommunity.com/profiles/${steamId}?xml=1`
  const res = await fetch(url, { signal: AbortSignal.timeout(PROFILE_FETCH_TIMEOUT_MS) })
  if (res.status === 429) {
    startProfileCooldown(Number(res.headers.get('retry-after')))
    throw new ProfileThrottledError()
  }
  if (!res.ok) throw new Error(`Steam profile ${steamId}: HTTP ${res.status}`)
  const xml = await res.text()
  const name = xml.match(/<steamID><!\[CDATA\[([\s\S]*?)\]\]><\/steamID>/)?.[1]
  const avatarUrl = xml.match(/<avatarFull><!\[CDATA\[([\s\S]*?)\]\]><\/avatarFull>/)?.[1]
  if (!name || !avatarUrl) throw new Error(`Steam profile ${steamId}: no ${name ? 'avatar' : 'name'} in response`)
  const info = { steamId, name, avatarUrl }
  authorInfoCache().set(`authors.${steamId}`, { ...info, fetchedAt: Date.now() })
  profileCooldownMs = 0
  profileFailedAt.delete(steamId)
  return info
}
