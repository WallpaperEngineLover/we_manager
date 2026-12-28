import { useQueryClient } from '@tanstack/react-query'
import { runLibraryTask, useLibraryTasks } from './useLibraryTasks'
import { t } from '../i18n'

async function scanBackups(): Promise<string> {
  const result = await window.electronAPI.backup.scan()
  const dropped = result.removed + result.unlinked
  const parts = [
    t('backup.scanSummary', { imported: result.imported, linked: result.linked }),
    dropped > 0 && t('backup.scanBrokenRemoved', { count: dropped }),
    result.previewsFixed > 0 && t('backup.scanThumbnailsFixed', { count: result.previewsFixed }),
    result.corrupted.length > 0 && t('backup.scanCorrupted', { count: result.corrupted.length, folders: result.corrupted.join(', ') })
  ]
  return `${parts.filter(Boolean).join(', ')}.`
}

export function useBackupScan() {
  const queryClient = useQueryClient()
  const scanning = useLibraryTasks().running.has('scan-backups')

  async function scan(): Promise<string | null> {
    const summary = await runLibraryTask('scan-backups', scanBackups)
    void queryClient.invalidateQueries({ queryKey: ['library'] })
    return summary
  }

  return { scanning, scan }
}
