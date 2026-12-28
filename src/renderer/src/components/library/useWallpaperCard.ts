import { useState, useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { WallpaperMeta } from '@shared/types'
import { ipcMessage } from '@shared/ipcError'
import { useToast } from '../common/Toast'
import { MAX_FPS } from '../common/sidebar/BasicsRows'
import { useSidebarPersist } from '../common/sidebar/sidebarPersist'
import { useBusy } from '../../hooks/useBusy'
import { t } from '../../i18n'
import { useApplyWallpaper } from '../../hooks/useWallpaperActions'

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
  const { persistAndMaybeRelaunch } = useSidebarPersist({ id: wallpaper.id, localPath: wallpaper.localPath, isActive: false })
  const [isApplying, runApply] = useBusy()
  const [unsubState, setUnsubState] = useState<'idle' | 'confirm' | 'pending'>('idle')
  const [error, setError] = useState<string | null>(null)
  const savedFps = wallpaper.fpsOverride != null ? String(wallpaper.fpsOverride) : ''
  const [fpsInput, setFpsInput] = useState(savedFps)
  const [syncedFps, setSyncedFps] = useState(savedFps)
  const [isAddingToPlaylist, runAdd] = useBusy()
  const [isRedownloading, setIsRedownloading] = useState(false)

  if (syncedFps !== savedFps) {
    setSyncedFps(savedFps)
    setFpsInput(savedFps)
  }

  const downloadPercentage = useDownloadPercentage(wallpaper, () => { setIsRedownloading(false) })

  async function refreshLibrary() {
    await queryClient.invalidateQueries({ queryKey: ['library'] })
  }

  async function handleRedownload(e: React.MouseEvent) {
    e.stopPropagation()
    if (isRedownloading) return
    setIsRedownloading(true)
    setError(null)
    try {
      await window.electronAPI.steam.redownload(wallpaper.id)
    } catch (err) {
      setError(ipcMessage(err))
    } finally {
      void refreshLibrary()
      setIsRedownloading(false)
    }
  }

  async function handleApply() {
    setError(null)
    await runApply(() => applyWallpaper(wallpaper.id, undefined, setError))
  }

  // what the number field can't read arrives as empty, which would take the limit away
  function handleFpsBlur(unreadable = false) {
    if (unreadable) {
      setFpsInput(String(wallpaper.fpsOverride ?? ''))
      return
    }
    const trimmed = fpsInput.trim()
    const parsed = trimmed === '' ? undefined : Math.min(parseInt(trimmed, 10), MAX_FPS)
    if (parsed !== undefined && (isNaN(parsed) || parsed < 1)) return
    setFpsInput(parsed === undefined ? '' : String(parsed))
    if (parsed !== wallpaper.fpsOverride) void persistAndMaybeRelaunch({ fpsOverride: parsed })
  }

  async function handleAddToPlaylist() {
    if (!currentPlaylistId || isAddingToPlaylist || isInCurrentPlaylist) return
    setError(null)
    await runAdd(async () => {
      try {
        await window.electronAPI.playlist.addItems(currentPlaylistId, [wallpaper.id])
        showToast(t('playlist.addedToCurrent'))
        void queryClient.invalidateQueries({ queryKey: ['playlists'] })
      } catch (err) {
        setError(ipcMessage(err))
      }
    })
  }

  async function handleUnsubscribeClick(e: React.MouseEvent) {
    e.stopPropagation()
    if (unsubState === 'idle') { setUnsubState('confirm'); return }
    if (unsubState !== 'confirm') return
    setUnsubState('pending')
    try {
      if (wallpaper.source === 'local') {
        const { failed } = await window.electronAPI.library.deleteLocal([wallpaper.id])
        if (failed.length > 0) throw new Error(failed[0].reason)
      } else {
        await window.electronAPI.steam.unsubscribe(wallpaper.id)
      }
      void queryClient.invalidateQueries({ queryKey: ['folders'] })
      await refreshLibrary()
    } catch (err) {
      setError(ipcMessage(err))
    } finally {
      // one with a backup keeps its card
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
