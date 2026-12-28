import { useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ipcMessage } from '@shared/ipcError'
import type { HotswapSettings, WallpaperMeta } from '@shared/types'
import { WARNING, useToast } from '../Toast'

export type PersistSettings = (patch: Partial<WallpaperMeta>) => Promise<void>

export type PreviewLive = (patch: HotswapSettings) => void

export interface SceneSectionProps {
  id: string
  meta: WallpaperMeta | null | undefined
  localPath: string | undefined
  stamp: string | undefined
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

  function showProblem(problem: string) {
    showToast(problem, WARNING)
  }

  async function store(patch: Partial<WallpaperMeta>) {
    const updated = await window.electronAPI.library.update(id, patch)
    queryClient.setQueryData(['library', 'item', id], updated)
    void queryClient.invalidateQueries({ queryKey: ['library'] })
  }

  // the controls go back to what is saved on their own
  const reported = (work: Promise<void>): Promise<void> => work.catch((err: unknown) => { showProblem(ipcMessage(err)) })

  const persistOnly = (patch: Partial<WallpaperMeta>) => reported(store(patch))

  async function storeAndRefresh(patch: Partial<WallpaperMeta>) {
    await store(patch)
    for (const problem of await window.electronAPI.wallpaper.refresh(id, patch)) showProblem(problem)
  }

  const persistAndMaybeRelaunch = (patch: Partial<WallpaperMeta>) => reported(storeAndRefresh(patch))

  function previewLive(patch: HotswapSettings) {
    if (!isActive) return
    if (livePreviewTimer.current) clearTimeout(livePreviewTimer.current)
    livePreviewTimer.current = setTimeout(() => {
      window.electronAPI.lwe.hotswapSettings(patch, localPath).catch(console.error)
    }, 80)
  }

  return { persistAndMaybeRelaunch, persistOnly, previewLive }
}
