import { randomUUID } from 'crypto'
import type { Profile, ScreenAction, ScreenTarget } from '@shared/types'
import { openStore } from '../utils/safeStore'
import { upsertById } from '../utils/collections'
import { getWallpaper } from './library.service'
import { getPlaybackStates } from './playlist-player.service'
import { getDisplayTargets } from './display.service'
import { getAssignments, isSplitActive, spanGroupOf } from './wallpaper-state.service'

interface ProfileStore {
  profiles: Profile[]
}

const store = openStore<ProfileStore>({
  name: 'profiles',
  defaults: { profiles: [] }
})

export function getProfiles(): Profile[] {
  return store.get('profiles')
}

export function getProfile(id: string): Profile | undefined {
  return getProfiles().find((p) => p.id === id)
}

export function saveProfile(profile: Omit<Profile, 'id'> & { id?: string }): Profile {
  const saved: Profile = { ...profile, id: profile.id ?? randomUUID() }
  store.set('profiles', upsertById(getProfiles(), saved))
  return saved
}

export function deleteProfile(id: string): void {
  store.set('profiles', getProfiles().filter((p) => p.id !== id))
}

export function currentScreenAction(screen: ScreenTarget): ScreenAction {
  const playing = getPlaybackStates().find((s) => s.screen === screen && s.playlistId && s.isPlaying)
  if (playing?.playlistId) return { type: 'playlist', playlistId: playing.playlistId }

  const assignments = getAssignments()
  const wallpaperId = assignments[screen] ?? assignments['*']
  if (wallpaperId && getWallpaper(wallpaperId)) {
    const group = spanGroupOf(screen)
    if (group) return { type: 'span', wallpaperId, screens: group }
    return isSplitActive(screen) ? { type: 'split', wallpaperId } : { type: 'wallpaper', wallpaperId }
  }
  return { type: 'stop' }
}

function withPlace(action: ScreenAction, screen: ScreenTarget): ScreenAction {
  const { playlistId, currentItemId: itemId } = getPlaybackStates().find((s) => s.screen === screen) ?? {}
  if (!playlistId || !itemId) return action
  if (action.type === 'playlist') return { ...action, itemId }
  const pausedOnIt = action.type === 'wallpaper' && action.wallpaperId === itemId
  return pausedOnIt ? { type: 'playlist', playlistId, itemId, paused: true } : action
}

/** What the screens can go back to later: unlike a profile it keeps where a playlist is, and one that is paused */
export function captureScreens(screens: ScreenTarget[]): Record<ScreenTarget, ScreenAction> {
  return Object.fromEntries(screens.map((screen) => [screen, withPlace(currentScreenAction(screen), screen)]))
}

export function captureProfile(name: string): Profile {
  return saveProfile({ name, screens: Object.fromEntries(getDisplayTargets().map((screen) => [screen, currentScreenAction(screen)])) })
}
