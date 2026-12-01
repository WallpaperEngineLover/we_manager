import { hasErrorCode } from '@shared/ipcError'

export function openWorkshopPage(id: string): void {
  window.electronAPI.shell.openExternal(`steam://url/CommunityFilePage/${id}`).catch(console.error)
}

export function openProfilePage(steamId: string): void {
  window.electronAPI.shell.openExternal(`steam://url/SteamIDPage/${steamId}`).catch(console.error)
}

// Backup-sourced wallpapers use their folder name as id, which isn't always
// a real Steam published file id (e.g. a manually renamed backup folder).
export function isWorkshopId(id: string): boolean {
  return /^\d+$/.test(id)
}

export function shouldRetrySteamQuery(failureCount: number, error: Error): boolean {
  return failureCount < 1 && !hasErrorCode(error, 'throttled')
}

export const steamQueryOptions = {
  retry: shouldRetrySteamQuery,
  retryDelay: 5000,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false
} as const
