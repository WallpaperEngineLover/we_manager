import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { WallpaperMeta } from '@shared/types'
import { useQuickOptimizeRunning } from '../../hooks/useQuickOptimize'
import { showSteamCheckNotice, dismissSteamCheckNotice } from '../../hooks/useSteamCheckNotice'
import { showBackupNotice } from '../../hooks/useBackupNotice'
import { useLibraryTasks, runLibraryTask, type LibraryTask, setLibraryTaskStatus, clearFinishedLibraryTaskStatus } from '../../hooks/useLibraryTasks'
import { staleWorkshopPages, useVerifyFiles } from '../../hooks/useWallpaperActions'
import { useBackupProgress } from './useBackupProgress'
import { t } from '../../i18n'

interface Input {
  wallpapers: WallpaperMeta[]
  selectedIds: Set<string>
  unavailableNotBackedUp: WallpaperMeta[]
}

export function useLibraryJobs({ wallpapers, selectedIds, unavailableNotBackedUp }: Input) {
  const queryClient = useQueryClient()
  const verifyFiles = useVerifyFiles()

  const { running: runningTasks, status: backupStatus } = useLibraryTasks()
  const quickRunning = useQuickOptimizeRunning()
  const runTask = (task: LibraryTask, work: () => Promise<string>) =>
    runLibraryTask(task, work).finally(() => { void queryClient.invalidateQueries({ queryKey: ['library'] }) })
  useEffect(() => clearFinishedLibraryTaskStatus, [])
  const backupTaskRunning = runningTasks.has('backup-selection') || runningTasks.has('backup-unavailable')
  const { backupProgress, liveProgress, lingeringProgress, clearLingering } = useBackupProgress(backupTaskRunning)

  const statusLine =
    liveProgress ??
    (backupTaskRunning ? (lingeringProgress ?? `${t('backup.backingUp')}...`) : (backupStatus ?? lingeringProgress))

  function backUp(task: LibraryTask, ids: string[]) {
    void runTask(task, async () => {
      const result = await window.electronAPI.backup.selection(ids)
      staleWorkshopPages(queryClient)
      showBackupNotice(result)
      return ''
    })
  }

  function handleBackupSelection() {
    if (selectedIds.size === 0) return
    const toBackUp = wallpapers.filter((w) => selectedIds.has(w.id) && w.source === 'workshop')
    if (toBackUp.length === 0) setLibraryTaskStatus(t('backup.noneSelected'))
    else backUp('backup-selection', toBackUp.map((w) => w.id))
  }

  function handleScanBackups() {
    void runTask('scan-backups', async () => {
      const result = await window.electronAPI.backup.scan()
      const dropped = result.removed + result.unlinked
      const parts = [
        t('backup.scanSummary', { imported: result.imported, linked: result.linked }),
        dropped > 0 && t('backup.scanBrokenRemoved', { count: dropped }),
        result.previewsFixed > 0 && t('backup.scanThumbnailsFixed', { count: result.previewsFixed }),
        result.corrupted.length > 0 && t('backup.scanCorrupted', { count: result.corrupted.length, folders: result.corrupted.join(', ') })
      ]
      return `${parts.filter(Boolean).join(', ')}.`
    })
  }

  function handleCheckUnavailable() {
    void runTask('check-unavailable', async () => {
      const result = await window.electronAPI.library.checkUnavailable()
      if (result.failed) {
        showSteamCheckNotice('library.checkUnavailableNoAnswer')
        return ''
      }
      dismissSteamCheckNotice()
      return t('library.checkedUnavailable', { count: result.checked, unavailable: result.unavailable })
    })
  }

  function handleBackupAllUnavailable() {
    if (unavailableNotBackedUp.length > 0) backUp('backup-unavailable', unavailableNotBackedUp.map((w) => w.id))
  }

  function handleVerifyFiles() {
    void runTask('verify-files', () => verifyFiles(undefined, setLibraryTaskStatus))
  }

  function handleScan() {
    void runTask('scan-library', async () => {
      const result = await window.electronAPI.library.scan()
      void queryClient.invalidateQueries({ queryKey: ['library-tags'] })
      return result.removed > 0
        ? t('library.scanCompleteRemoved', { imported: result.imported, removed: result.removed })
        : t('library.scanComplete', { imported: result.imported })
    })
  }

  return {
    runningTasks,
    quickRunning,
    backupProgress,
    liveProgress,
    statusLine,
    clearStatus: () => { setLibraryTaskStatus(null); clearLingering() },
    handleBackupSelection,
    handleScanBackups,
    handleCheckUnavailable,
    handleBackupAllUnavailable,
    handleVerifyFiles,
    handleScan
  }
}

export type LibraryJobs = ReturnType<typeof useLibraryJobs>
