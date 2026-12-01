import { useState, useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { WallpaperMeta } from '@shared/types'
import { useToast } from '../common/Toast'
import { t } from '../../i18n'
import { markWorkshopSubscribed, useApplyWallpaper } from '../../hooks/useWallpaperActions'

interface Input {
  wallpaper: WallpaperMeta
  currentPlaylistId: string | null
  isInCurrentPlaylist: boolean
}

function useDownloadPercentage(wallpaper: WallpaperMeta, onEnd: () => void): number | null {
  const [percentage, setPercentage] = useState<number | null>(null)
  const { id, downloading } = wallpaper

  useEffect(() => {
    if (!downloading) return
    const off = window.electronAPI.on.downloadProgress((progress) => {
      if (progress.itemId !== id) return
      if (progress.status === 'downloading') {
        setPercentage(progress.percentage)
      } else {
        setPercentage(null)
        onEnd()
      }
    })
    return () => {
      off()
      setPercentage(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [downloading, id])

  return percentage
}

export function useWallpaperCard({ wallpaper, currentPlaylistId, isInCurrentPlaylist }: Input) {
  const { showToast } = useToast()
  const applyWallpaper = useApplyWallpaper()
  const queryClient = useQueryClient()
  const [isApplying, setIsApplying] = useState(false)
  const [unsubState, setUnsubState] = useState<'idle' | 'confirm' | 'pending'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [fpsInput, setFpsInput] = useState(wallpaper.fpsOverride != null ? String(wallpaper.fpsOverride) : '')
  const [isAddingToPlaylist, setIsAddingToPlaylist] = useState(false)
  const [isRedownloading, setIsRedownloading] = useState(false)

  const downloadPercentage = useDownloadPercentage(wallpaper, () => { setIsRedownloading(false) })

  function refreshLibrary() {
    void queryClient.invalidateQueries({ queryKey: ['library'] })
  }

  async function handleRedownload(e: React.MouseEvent) {
    e.stopPropagation()
    if (isRedownloading) return
    setIsRedownloading(true)
    setError(null)
    try {
      await window.electronAPI.steam.redownload(wallpaper.id)
      refreshLibrary()
    } catch (err) {
      setError((err as Error).message)
      refreshLibrary()
    } finally {
      setIsRedownloading(false)
    }
  }

  async function handleApply() {
    setIsApplying(true)
    setError(null)
    try {
      await applyWallpaper(wallpaper.id, undefined, setError)
    } finally {
      setIsApplying(false)
    }
  }

  function handleFpsBlur() {
    const trimmed = fpsInput.trim()
    const parsed = trimmed === '' ? undefined : parseInt(trimmed, 10)
    if (parsed !== undefined && (isNaN(parsed) || parsed < 1)) return
    const current = wallpaper.fpsOverride
    if ((parsed ?? undefined) === current) return
    window.electronAPI.library.update(wallpaper.id, { fpsOverride: parsed }).catch(console.error)
  }

  async function handleAddToPlaylist() {
    if (!currentPlaylistId || isAddingToPlaylist || isInCurrentPlaylist) return
    setIsAddingToPlaylist(true)
    setError(null)
    try {
      await window.electronAPI.playlist.addItems(currentPlaylistId, [wallpaper.id])
      showToast(t('playlist.addedToCurrent'))
      void queryClient.invalidateQueries({ queryKey: ['playlists'] })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setIsAddingToPlaylist(false)
    }
  }

  async function handleUnsubscribeClick(e: React.MouseEvent) {
    e.stopPropagation()
    if (unsubState === 'idle') { setUnsubState('confirm'); return }
    if (unsubState !== 'confirm') return
    setUnsubState('pending')
    try {
      await window.electronAPI.steam.unsubscribe(wallpaper.id)
      markWorkshopSubscribed(queryClient, [wallpaper.id], false)
      refreshLibrary()
      void queryClient.invalidateQueries({ queryKey: ['folders'] })
    } catch (err) {
      setError((err as Error).message)
      setUnsubState('idle')
    }
  }

  async function handleOpenLocally() {
    if (!wallpaper.localPath) return
    await window.electronAPI.shell.openPath(wallpaper.localPath)
  }

  return {
    isApplying,
    unsubState,
    setUnsubState,
    error,
    setError,
    fpsInput,
    setFpsInput,
    isAddingToPlaylist,
    isRedownloading,
    downloadPercentage,
    handleRedownload,
    handleApply,
    handleFpsBlur,
    handleAddToPlaylist,
    handleUnsubscribeClick,
    handleOpenLocally
  }
}

export type WallpaperCardState = ReturnType<typeof useWallpaperCard>
