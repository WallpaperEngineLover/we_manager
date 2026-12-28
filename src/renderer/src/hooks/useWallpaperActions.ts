import { useQueryClient, type InfiniteData, type QueryClient } from '@tanstack/react-query'
import type { ScreenTarget, WorkshopQueryResult } from '@shared/types'
import { ipcMessage } from '@shared/ipcError'
import { cardPlayNeedsScreenChoice } from '@shared/playScreen'
import { WARNING, useToast } from '../components/common/Toast'
import { askPlayScreen } from '../components/common/PlayScreenPrompt'
import { failureParts } from '../utils/wallpaper'
import { t } from '../i18n'
import { configQuery } from './queries'
import { displayTargetsQuery } from './useDisplayTargets'

export function useApplyWallpaper(): (
  id: string,
  screen?: ScreenTarget,
  onError?: (message: string) => void
) => Promise<void> {
  const queryClient = useQueryClient()
  const { showToast } = useToast()

  const warn = (message: string) => { showToast(message, WARNING) }

  return async (id, screen, onError = warn) => {
    try {
      let chosen = screen
      if (chosen === undefined) {
        const targets = await queryClient.fetchQuery(displayTargetsQuery)
        if (cardPlayNeedsScreenChoice(targets)) {
          const screens = targets.filter((name) => name !== '*')
          const config = await queryClient.fetchQuery({ ...configQuery, staleTime: 30_000 })
          const remembered = config?.playScreenDefault ?? null
          if (remembered !== null && (remembered === '*' || screens.includes(remembered))) {
            chosen = remembered
          } else {
            const picked = await askPlayScreen(screens)
            if (picked === null) return
            chosen = picked.screen
            if (picked.always) {
              await window.electronAPI.config.setPlayScreenDefault(picked.screen)
              void queryClient.invalidateQueries({ queryKey: ['config'] })
            }
          }
        }
      }
      await window.electronAPI.wallpaper.apply({ wallpaperId: id, screen: chosen })
      void queryClient.invalidateQueries({ queryKey: ['library'] })
    } catch (err) {
      onError(ipcMessage(err))
    }
  }
}

export function useShowSpan(): (id: string, title: string, screens: ScreenTarget[]) => Promise<boolean> {
  const queryClient = useQueryClient()
  const { showToast } = useToast()

  return async (id, title, screens) => {
    let shown = false
    try {
      shown = (await window.electronAPI.wallpaper.showSpan(id, screens)).ok
      if (shown) showToast(t('span.done', { title, screens: screens.join(', ') }))
    } catch (err) {
      showToast(ipcMessage(err), WARNING)
    }
    for (const key of ['screen-assignments', 'display-targets', 'library']) void queryClient.invalidateQueries({ queryKey: [key] })
    return shown
  }
}

export function markWorkshopSubscribed(queryClient: QueryClient, id: string, subscribed: boolean): void {
  for (const query of queryClient.getQueryCache().findAll({ queryKey: ['workshop'] })) {
    queryClient.setQueryData<InfiniteData<WorkshopQueryResult>>(
      query.queryKey,
      (data) =>
        data && {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            items: page.items.map((item) =>
              item.publishedFileId === id && item.isSubscribed !== subscribed ? { ...item, isSubscribed: subscribed } : item
            )
          }))
        },
      // the rest of the page is as old as before
      { updatedAt: query.state.dataUpdatedAt }
    )
  }
  // the list of subscriptions has other items now, it is read again when it is opened the next time
  void queryClient.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] === 'workshop' && queryKey[2] === 'subscribed', refetchType: 'none' })
}

export function useSubscribe(): (id: string) => Promise<void> {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  return async (id) => {
    try {
      await window.electronAPI.steam.subscribe(id)
    } catch (err) {
      showToast(t('subscribe.failed', { error: ipcMessage(err) }), WARNING)
      return
    }
    void queryClient.invalidateQueries({ queryKey: ['library'] })
  }
}

// unsubscribing can drop a wallpaper from the library, and with it from its folder
export function useUnsubscribe(): (ids: string[]) => Promise<void> {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  return async (ids) => {
    const results = await Promise.allSettled(ids.map((id) => window.electronAPI.steam.unsubscribe(id)))
    const failure = results.find((result) => result.status === 'rejected')
    if (failure) showToast(t('subscribe.unsubscribeFailed', { error: ipcMessage(failure.reason) }), WARNING)
    void queryClient.invalidateQueries({ queryKey: ['library'] })
    void queryClient.invalidateQueries({ queryKey: ['folders'] })
  }
}

// folders of the user's own in a library folder; callers ask for confirmation first
export function useDeleteLocal(): (ids: string[]) => Promise<void> {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  return async (ids) => {
    try {
      const { removed, failed } = await window.electronAPI.library.deleteLocal(ids)
      const parts = removed > 0 || failed.length === 0 ? [t('localDelete.removed', { count: removed })] : []
      showToast([...parts, ...failureParts(failed)].join(', '), failed.length > 0 ? WARNING : undefined)
    } catch (err) {
      showToast(ipcMessage(err), WARNING)
    }
    void queryClient.invalidateQueries({ queryKey: ['library'] })
    void queryClient.invalidateQueries({ queryKey: ['folders'] })
  }
}

function useRepairFiles(): (ids: string[], onStatus: (text: string) => void) => Promise<string> {
  const queryClient = useQueryClient()
  return async (ids, onStatus) => {
    onStatus(t('verify.starting', { count: ids.length }))
    void queryClient.invalidateQueries({ queryKey: ['library'] })
    let latest: { done: number; total: number } | null = null
    const off = window.electronAPI.on.repairProgress(({ done, total }) => {
      latest = { done, total }
      if (done >= total) {
        off()
        onStatus(t('verify.repairFinished', { done, total }))
      } else {
        onStatus(t('verify.repairProgress', { done, total }))
      }
    })
    try {
      const result = await window.electronAPI.steam.repair(ids)
      if (result.started === 0) off()
      const progress = latest as { done: number; total: number } | null
      let summary = progress
        ? t(progress.done >= progress.total ? 'verify.repairFinished' : 'verify.repairProgress', { done: progress.done, total: progress.total })
        : t('verify.repairing', { count: result.started })
      if (result.failed > 0) summary += ', ' + t('common.failedCount', { count: result.failed })
      return summary
    } catch (err) {
      off()
      return ipcMessage(err)
    } finally {
      void queryClient.invalidateQueries({ queryKey: ['library'] })
    }
  }
}

// ids undefined = all workshop wallpapers; damaged ones redownload after a confirm
export function useVerifyFiles(): (ids: string[] | undefined, onStatus: (text: string) => void) => Promise<string> {
  const queryClient = useQueryClient()
  const repairFiles = useRepairFiles()
  return async (ids, onStatus) => {
    const off = window.electronAPI.on.verifyProgress(({ done, total }) => { onStatus(t('verify.progress', { done, total })) })
    let result
    try {
      result = await window.electronAPI.steam.verify(ids)
    } catch (err) {
      return ipcMessage(err)
    } finally {
      off()
      void queryClient.invalidateQueries({ queryKey: ['library'] })
    }
    const { checked, skipped, damaged } = result
    const parts = [
      damaged.length === 0
        ? t('verify.noProblems', { count: checked })
        : t('verify.foundDamaged', { count: damaged.length })
    ]
    if (skipped > 0) parts.push(t('verify.skipped', { count: skipped }))
    if (damaged.length === 0 || !confirm(t('verify.repairConfirm', { count: damaged.length }))) return parts.join(', ')
    return repairFiles(damaged, onStatus)
  }
}
