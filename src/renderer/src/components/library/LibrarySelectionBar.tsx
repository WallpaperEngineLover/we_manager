import { Archive, Loader2, ShieldAlert, Tags, X, Zap } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { isOwnWallpaper } from '@shared/ownWallpaper'
import type { WallpaperMeta } from '@shared/types'
import { runQuickOptimize } from '../../hooks/useQuickOptimize'
import { isOptimizableVideo } from '../../utils/wallpaper'
import { t } from '../../i18n'
import { openOwnTags } from './OwnTagsModal'
import type { LibraryJobs } from './useLibraryJobs'

interface Props {
  jobs: LibraryJobs
  shownCount: number
  /** also from the other pages */
  selected: WallpaperMeta[]
  selectedIds: Set<string>
  unavailableNotBackedUp: WallpaperMeta[]
  unavailableCount: number
  isBackupConfigured: boolean
}

export default function LibrarySelectionBar({
  jobs,
  shownCount,
  selected,
  selectedIds,
  unavailableNotBackedUp,
  unavailableCount,
  isBackupConfigured
}: Props) {
  const queryClient = useQueryClient()
  const own = selected.filter(isOwnWallpaper)
  const optimizable = selected.filter(isOptimizableVideo)
  const { runningTasks, quickRunning, liveProgress, statusLine, clearStatus, handleBackupSelection, handleBackupAllUnavailable } = jobs

  return (
    <>
      <div className="flex min-h-10 items-center gap-2 border-b border-fg/5 px-4 py-1.5">
        <span className="text-xs text-gray-600">
          {selectedIds.size > 0
            ? t('library.countSelected', { selected: selectedIds.size, count: shownCount })
            : t('playlist.count', { count: shownCount })}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {unavailableNotBackedUp.length > 0 && (
            <button
              onClick={handleBackupAllUnavailable}
              disabled={runningTasks.has('backup-unavailable') || !isBackupConfigured}
              title={
                isBackupConfigured
                  ? t('library.backupUnavailableHint', {
                      count: unavailableNotBackedUp.length,
                      done: unavailableCount - unavailableNotBackedUp.length
                    })
                  : t('backup.configureFirst')
              }
              className="flex items-center gap-1.5 rounded-lg bg-amber-600/80 px-3 py-1.5 text-xs text-white hover:bg-amber-600 disabled:opacity-50"
            >
              {runningTasks.has('backup-unavailable') ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <ShieldAlert size={12} />
              )}
              {t('library.backupUnavailable', { count: unavailableNotBackedUp.length })}
            </button>
          )}
          {own.length > 0 && (
            <button
              onClick={() => { openOwnTags(own) }}
              className="flex items-center gap-1.5 rounded-lg bg-fg/5 px-3 py-1.5 text-xs text-gray-300 hover:bg-fg/10"
            >
              <Tags size={12} />
              {t('ownTags.action')}
            </button>
          )}
          {optimizable.length > 0 && (
            <button
              onClick={() => {
                void runQuickOptimize(
                  optimizable.map((w) => w.id),
                  () => { void queryClient.invalidateQueries({ queryKey: ['library'] }) }
                )
              }}
              disabled={quickRunning}
              className="flex items-center gap-1.5 rounded-lg bg-fg/5 px-3 py-1.5 text-xs text-gray-300 hover:bg-fg/10 disabled:opacity-50"
            >
              {quickRunning ? <Loader2 size={12} className="animate-spin" /> : <Zap size={12} />}
              {t('quick.action')}
            </button>
          )}
          {selectedIds.size > 0 && (
            <button
              onClick={handleBackupSelection}
              disabled={runningTasks.has('backup-selection') || !isBackupConfigured}
              title={isBackupConfigured ? t('library.backupSelectionHint') : t('backup.configureFirst')}
              className="flex items-center gap-1.5 rounded-lg bg-fg/5 px-3 py-1.5 text-xs text-gray-300 hover:bg-fg/10 disabled:opacity-50"
            >
              {runningTasks.has('backup-selection') ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <Archive size={12} />
              )}
              {t('library.backupSelection')}
            </button>
          )}
        </div>
      </div>

      {statusLine && (
        <div className="flex items-center gap-2 border-b border-fg/5 px-4 py-2 text-xs text-gray-400">
          <span className="min-w-0 flex-1 truncate" title={statusLine}>{statusLine}</span>
          {!liveProgress && runningTasks.size === 0 && (
            <button
              onClick={() => { clearStatus() }}
              title={t('common.close')}
              className="shrink-0 rounded p-0.5 text-gray-500 hover:bg-fg/10 hover:text-gray-200"
            >
              <X size={12} />
            </button>
          )}
        </div>
      )}
    </>
  )
}
