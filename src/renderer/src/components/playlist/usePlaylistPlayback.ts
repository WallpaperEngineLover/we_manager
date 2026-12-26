import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Playlist, PlaylistPlaybackState, ScreenTarget } from '@shared/types'

export function usePlaylistPlayback(playlist: Playlist | null, screen: ScreenTarget, playbackStates: PlaylistPlaybackState[]) {
  const queryClient = useQueryClient()
  const [error, setError] = useState<string | null>(null)

  const thisStates = playbackStates.filter((s) => s.playlistId === playlist?.id && (screen === '*' || s.screen === screen))
  const isThisPlaylistActive = thisStates.length > 0
  const isPlaying = thisStates.some((s) => s.isPlaying)
  const currentItemIds = new Set(thisStates.map((s) => s.currentItemId))

  const refreshState = () => void queryClient.invalidateQueries({ queryKey: ['playlist-playback-state'] })

  async function attempt(start: () => Promise<unknown>) {
    setError(null)
    try {
      await start()
      refreshState()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const play = () => (playlist ? attempt(() => window.electronAPI.playlist.start(playlist.id, screen)) : Promise.resolve())

  async function playItem(wallpaperId: string) {
    if (!playlist) return
    const playingIt = thisStates.filter((s) => s.isPlaying && s.currentItemId === wallpaperId)
    if (playingIt.length > 0) {
      await window.electronAPI.playlist.pause(playingIt.map((s) => s.screen))
      refreshState()
      return
    }
    await attempt(() => window.electronAPI.playlist.playItem(playlist.id, wallpaperId, isThisPlaylistActive ? undefined : screen))
  }

  async function onItsScreens(action: (screens: ScreenTarget[]) => Promise<unknown>) {
    await action(thisStates.map((s) => s.screen))
    refreshState()
  }

  async function stop() {
    for (const s of thisStates) await window.electronAPI.playlist.stop(s.screen)
    refreshState()
  }

  const pauseResume = () => onItsScreens(isPlaying ? window.electronAPI.playlist.pause : window.electronAPI.playlist.resume)

  // starting a playlist that is already on a screen would restart it and take the other screens too
  function playOrResume() {
    if (!isThisPlaylistActive) return play()
    return isPlaying ? Promise.resolve() : onItsScreens(window.electronAPI.playlist.resume)
  }

  return {
    error,
    thisStates,
    isThisPlaylistActive,
    isPlaying,
    currentItemIds,
    play,
    playItem,
    pauseResume,
    playOrResume,
    stop,
    next: () => onItsScreens(window.electronAPI.playlist.next),
    previous: () => onItsScreens(window.electronAPI.playlist.previous)
  }
}
