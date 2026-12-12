import { useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { ImageAdjustments, WallpaperAlignment, WallpaperMeta } from '@shared/types'
import type { VideoSegment } from '@shared/videoTrim'
import { useToast } from '../Toast'
import { hotswapFromPatch, needsRestart, reachesSplit } from './sidebarPatch'

export type PersistSettings = (patch: Partial<WallpaperMeta>) => Promise<void>

export interface LivePatch {
  volume?: number
  zoom?: number
  offsetX?: number
  offsetY?: number
  alignment?: WallpaperAlignment
  speed?: number
  imageAdjustments?: ImageAdjustments
  videoSegments?: VideoSegment[]
  videoSeek?: number
}

export type PreviewLive = (patch: LivePatch) => void

export interface SceneSectionProps {
  id: string
  meta: WallpaperMeta | null | undefined
  localPath: string | undefined
  lweInstalled: boolean
  live: boolean
  persist: PersistSettings
  preview: PreviewLive
}

interface PersistInput {
  id: string
  localPath: string | undefined
  isActive: boolean
}

export function useSidebarPersist({ id, localPath, isActive }: PersistInput): {
  persistAndMaybeRelaunch: PersistSettings
  persistOnly: PersistSettings
  previewLive: PreviewLive
} {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const livePreviewTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  async function persistOnly(patch: Partial<WallpaperMeta>) {
    const updated = await window.electronAPI.library.update(id, patch)
    queryClient.setQueryData(['library', 'item', id], updated)
    void queryClient.invalidateQueries({ queryKey: ['library'] })
  }

  async function reapply(patch: Partial<WallpaperMeta>) {
    // a hotswap held for a loading engine can fail a minute later: only screens still showing this wallpaper get it again
    const current = await window.electronAPI.wallpaper.getAssignments()
    for (const { screen, split, span } of current.filter((a) => a.wallpaperId === id)) {
      try {
        if (span) {
          if (span[0] === screen) await window.electronAPI.wallpaper.showSpan(id, span)
        } else if (!split) await window.electronAPI.wallpaper.apply({ wallpaperId: id, screen })
        else if (reachesSplit(patch)) await window.electronAPI.wallpaper.showSplit(screen)
      } catch (err) {
        showToast((err as Error).message, { warning: true, durationMs: 6000 })
      }
    }
  }

  async function persistAndMaybeRelaunch(patch: Partial<WallpaperMeta>) {
    await persistOnly(patch)
    if (!isActive) return
    const swapped = !needsRestart(patch) && (await window.electronAPI.lwe.hotswapSettings(hotswapFromPatch(patch), localPath)).ok
    if (!swapped) await reapply(patch)
    void queryClient.invalidateQueries({ queryKey: ['screen-assignments'] })
  }

  function previewLive(patch: LivePatch) {
    if (!isActive) return
    if (livePreviewTimer.current) clearTimeout(livePreviewTimer.current)
    livePreviewTimer.current = setTimeout(() => {
      window.electronAPI.lwe.hotswapSettings(patch, localPath).catch(console.error)
    }, 80)
  }

  return { persistAndMaybeRelaunch, persistOnly, previewLive }
}
