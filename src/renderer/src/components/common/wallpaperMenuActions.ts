import type { QueryClient } from '@tanstack/react-query'
import type { ExtraLibrary, WallpaperMeta } from '@shared/types'
import { showBackupNotice, showSingleBackupNotice } from '../../hooks/useBackupNotice'
import { staleWorkshopPages } from '../../hooks/useWallpaperActions'
import { transferSummary } from '../../utils/wallpaper'
import { t } from '../../i18n'

export interface MenuContext {
  queryClient: QueryClient
  showToast: (message: string) => void
}

export async function backupWallpapers(backupable: WallpaperMeta[], { queryClient, showToast }: MenuContext) {
  try {
    if (backupable.length === 1) {
      const result = await window.electronAPI.backup.item(backupable[0].id)
      showSingleBackupNotice(result)
    } else {
      showBackupNotice(await window.electronAPI.backup.selection(backupable.map((w) => w.id)))
    }
  } catch (err) {
    showToast(t('backup.failed', { error: (err as Error).message }))
  }
  staleWorkshopPages(queryClient)
  void queryClient.invalidateQueries({ queryKey: ['library'] })
}

export async function removeBackups(backups: WallpaperMeta[], { queryClient, showToast }: MenuContext) {
  const backupOnly = backups.filter((w) => w.source === 'backup').length
  const question =
    backups.length === 1
      ? t('backup.deleteOne', { title: backups[0].title })
      : t('backup.deleteMany', { count: backups.length })
  const note =
    backupOnly === 0
      ? ''
      : backups.length === 1
        ? t('backup.deleteOneNote')
        : t('backup.deleteManyNote', { count: backupOnly })
  if (!confirm(note ? `${question}\n\n${note}` : question)) return

  const result = await window.electronAPI.backup.remove(backups.map((w) => w.id))
  let summary = t('backup.removed', { count: result.removed })
  if (result.keptDirs.length > 0) summary += ' ' + t('backup.keptOutside', { count: result.keptDirs.length })
  if (result.failed > 0) summary += ', ' + t('common.failedCount', { count: result.failed })
  showToast(summary)
  void queryClient.invalidateQueries({ queryKey: ['library'] })
  void queryClient.invalidateQueries({ queryKey: ['folders'] })
}

export async function transferWallpapers(
  transferable: WallpaperMeta[],
  library: ExtraLibrary,
  mode: 'copy' | 'move',
  { queryClient, showToast }: MenuContext
) {
  if (mode === 'move') {
    const workshop = transferable.filter((w) => w.source === 'workshop').length
    const backupOnly = transferable.filter((w) => w.source === 'backup').length
    const notes = [
      workshop > 0 && t('transfer.moveUnsubscribes', { count: workshop }),
      backupOnly > 0 && t('transfer.moveLeavesBackup', { count: backupOnly })
    ].filter(Boolean)
    if (notes.length > 0 && !confirm(`${t('transfer.moveConfirm', { library: library.name })}\n\n${notes.join('\n')}`)) return
  }
  try {
    const result = await window.electronAPI.library.transfer(
      transferable.map((w) => w.id),
      library.path,
      mode
    )
    showToast(transferSummary(result, mode, library.name))
  } catch (err) {
    showToast(t(mode === 'copy' ? 'transfer.copyFailed' : 'transfer.moveFailed', { error: (err as Error).message }))
  }
  if (mode === 'move') staleWorkshopPages(queryClient)
  void queryClient.invalidateQueries({ queryKey: ['library'] })
}
