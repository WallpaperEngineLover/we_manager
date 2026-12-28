import { hasErrorCode } from '@shared/ipcError'
import { openExternal } from './links'

export function openWorkshopPage(id: string): void {
  openExternal(`steam://url/CommunityFilePage/${id}`)
}

export function openProfilePage(steamId: string): void {
  openExternal(`steam://url/SteamIDPage/${steamId}`)
}

// Backup-sourced wallpapers use their folder name as id, which isn't always
// a real Steam published file id (e.g. a manually renamed backup folder).
export function isWorkshopId(id: string): boolean {
  return /^\d+$/.test(id)
}

export function shouldRetrySteamQuery(failureCount: number, error: Error): boolean {
  return failureCount < 1 && !hasErrorCode(error, 'throttled')
}

// kept this long after the last view of it closed; older than its own staleTime it still refreshes when shown
const STEAM_KEPT_MS = 30 * 60_000

export const steamQueryOptions = {
  gcTime: STEAM_KEPT_MS,
  retry: shouldRetrySteamQuery,
  retryDelay: 5000,
  refetchOnWindowFocus: false,
  // one that failed without a network is tried again, what is already shown stays
  refetchOnReconnect: ({ state }: { state: { data: unknown; status: string } }) => state.data === undefined || state.status === 'error'
} as const
