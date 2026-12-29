import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { FavoriteStatus } from '@shared/types'
import type { EditorCommand } from '@shared/editorCommand'
import { useToast } from '../components/common/Toast'
import { openPublish } from '../components/workshop/PublishModal'
import { openDeleteUploads } from '../components/workshop/DeleteUploadsModal'
import { openChooseUpload } from '../components/workshop/ChooseUploadModal'
import { screenLabel } from '../utils/screens'
import { t } from '../i18n'
import { LWE_INSTALL_PROGRESS_KEY, PLAYBACK_STATES_KEY, UPDATE_STATUS_KEY } from './queries'
import { FAVORITE_IDS_KEY, FAVORITE_STATUS_KEY } from './useFavorites'
import { addLostVotes } from './useLostVotesNotice'
import { DISLIKED_IDS_KEY, VOTED_IDS_KEY } from './useVotes'
import { FAILED_VOTES_KEY } from './useCardBorders'
import { HOTKEYS_KEY } from './useHotkeys'
import { WORKSHOP_LOCK_KEY } from './useWorkshopLock'
import { useStableCallback } from './useStableCallback'
import { markWorkshopSubscribed } from './useWallpaperActions'

function useQueryCacheEvents(): void {
  const queryClient = useQueryClient()
  useEffect(() => {
    const on = window.electronAPI.on
    const offs = [
      on.lweInstallProgress((progress) => { queryClient.setQueryData(LWE_INSTALL_PROGRESS_KEY, progress) }),
      on.votedIdsChanged((ids) => { queryClient.setQueryData(VOTED_IDS_KEY, ids) }),
      on.dislikedIdsChanged((ids) => { queryClient.setQueryData(DISLIKED_IDS_KEY, ids) }),
      on.favoriteIdsChanged((ids) => { queryClient.setQueryData(FAVORITE_IDS_KEY, ids) }),
      on.failedVotesChanged((failed) => { queryClient.setQueryData(FAILED_VOTES_KEY, failed) }),
      on.votesLost((lost) => {
        for (const id of lost.ids) void queryClient.invalidateQueries({ queryKey: ['steam-vote', id] })
        addLostVotes(lost)
      }),
      on.subscriptionChanged(({ id, subscribed }) => { markWorkshopSubscribed(queryClient, id, subscribed) }),
      // a load that failed while Steam was closed or the window hidden, what is already shown stays
      on.steamStatus((running) => {
        if (!running) return
        for (const key of ['workshop', 'workshop-detail']) {
          void queryClient.refetchQueries({ queryKey: [key], type: 'active', predicate: ({ state }) => state.status === 'error' && state.data === undefined })
        }
      }),
      on.updateStatus((status) => { queryClient.setQueryData(UPDATE_STATUS_KEY, status) }),
      on.hotkeysChanged((state) => { queryClient.setQueryData(HOTKEYS_KEY, state) }),
      on.playlistStateChanged((states) => { queryClient.setQueryData(PLAYBACK_STATES_KEY, states) }),
      on.workshopLock((state) => { queryClient.setQueryData(WORKSHOP_LOCK_KEY, state) }),
      on.displayChanged(() => {
        void queryClient.invalidateQueries({ queryKey: ['display-targets'] })
        void queryClient.invalidateQueries({ queryKey: ['screen-assignments'] })
      }),
      on.playlistsSynced(() => { void queryClient.invalidateQueries({ queryKey: ['playlists'] }) })
    ]
    return () => { for (const off of offs) off() }
  }, [queryClient])
}

// scans and watchers report in bursts, one refetch per half second is enough
function useLibraryChangedRefetch(): void {
  const queryClient = useQueryClient()
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const off = window.electronAPI.on.libraryChanged(() => {
      if (timer) return
      timer = setTimeout(() => {
        timer = null
        void queryClient.invalidateQueries({ queryKey: ['library'] })
      }, 500)
    })
    return () => {
      off()
      if (timer) clearTimeout(timer)
    }
  }, [queryClient])
}

function newReadBackFailures(before: FavoriteStatus | undefined, status: FavoriteStatus): number {
  const known = before?.failed ?? {}
  return Object.entries(status.failed).filter(([id, failure]) => failure.readBack && !known[id]).length
}

function useToastEvents(): void {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  useEffect(() => {
    const on = window.electronAPI.on
    const offs = [
      on.favoriteStatusChanged((status) => {
        const failures = newReadBackFailures(queryClient.getQueryData<FavoriteStatus>(FAVORITE_STATUS_KEY), status)
        queryClient.setQueryData(FAVORITE_STATUS_KEY, status)
        if (failures > 0) showToast(t('favorite.readBackFailed', { count: failures }), { warning: true, durationMs: 8000 })
      }),
      on.wallpaperCrashed((event) => {
        const where = event.screen === '*' ? '' : ` ${t('status.onScreen', { screen: screenLabel(event.screen) })}`
        showToast(`${event.title}${where}: ${event.outcome}`, { warning: true, durationMs: 8000 })
      }),
      on.appRule(({ name, state }) => { showToast(t(`appRule.${state}`, { name })) }),
      on.scheduleFired((name) => { showToast(t('schedule.fired', { name })) })
    ]
    return () => { for (const off of offs) off() }
  }, [queryClient, showToast])
}

export function useAppEvents(): void {
  useQueryCacheEvents()
  useLibraryChangedRefetch()
  useToastEvents()
}

// a folder handed over on the command line (`--publish`, the wallpaper editor's export): at start and by a second launch
// and the editor's Workshop menu: Browse Assets shows the Workshop's assets, Delete Workshop Uploads the user's own items
export function useEditorLaunch(browseAssets: (assets: 'asset' | 'script') => void, ready: boolean): void {
  const showAssets = useStableCallback(browseAssets)
  useEffect(() => {
    if (!ready) return
    void window.electronAPI.workshop.takePendingPublish().then((folder) => { if (folder) openPublish(folder) })
    return window.electronAPI.on.openPublish((folder) => { openPublish(folder) })
  }, [ready])

  useEffect(() => {
    if (!ready) return
    const run = (command: EditorCommand): void => {
      if (command.kind === 'delete-uploads') openDeleteUploads()
      else if (command.kind === 'choose-upload') openChooseUpload()
      else showAssets(command.assets)
    }
    void window.electronAPI.workshop.takePendingEditorCommand().then((command) => { if (command) run(command) })
    return window.electronAPI.on.editorCommand(run)
  }, [ready, showAssets])
}
