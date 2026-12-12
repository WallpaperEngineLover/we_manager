import { Archive, ChevronDown, ChevronUp, Folder, Plus, RefreshCw, ShieldCheck, WifiOff } from 'lucide-react'
import type { LibraryFilters } from '@shared/types'
import PreviewSizeToggle from '../common/PreviewSizeToggle'
import { pickNewWallpapers } from '../create/newWallpaperQueue'
import { FiltersToggle, PageSizeSelect, PanelToggle, ResetFiltersButton, SearchInput, ToolbarButton } from '../common/GridControls'
import { DEFAULT_STATE, type LibraryFilterControls } from './libraryFilters'
import type { LibraryJobs } from './useLibraryJobs'
import type { PreviewSize } from '../../hooks/usePreviewSize'
import { usePersistentState } from '../../hooks/usePersistentState'
import { t } from '../../i18n'

interface Props {
  controls: LibraryFilterControls
  jobs: LibraryJobs
  showFilters: boolean
  setShowFilters: (update: (open: boolean) => boolean) => void
  showFolders: boolean
  setShowFolders: (update: (open: boolean) => boolean) => void
  pageSize: number
  setPageSize: (size: number) => void
  previewSize: PreviewSize
  setPreviewSize: (size: PreviewSize) => void
  isBackupConfigured: boolean
}

export default function LibraryToolbar({
  controls,
  jobs,
  showFilters,
  setShowFilters,
  showFolders,
  setShowFolders,
  pageSize,
  setPageSize,
  previewSize,
  setPreviewSize,
  isBackupConfigured
}: Props) {
  const { search, setSearch, sort, setSort, setFilterState, activeCount, videoOnly, sortBy } = controls
  const [showActions, setShowActions] = usePersistentState('we-library-show-actions', false, (stored) => stored === true)
  const { runningTasks, handleScan, handleScanBackups, handleCheckUnavailable, handleVerifyFiles } = jobs

  return (
    <div className="flex flex-col gap-3 border-b border-fg/5 px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <FiltersToggle open={showFilters} activeCount={activeCount} onClick={() => { setShowFilters((v) => !v) }} />
        <PanelToggle icon={Folder} label={t('library.folders')} open={showFolders} onClick={() => { setShowFolders((v) => !v) }} />
        <SearchInput value={search} placeholder={t('picker.search')} onChange={setSearch} />
        <ToolbarButton icon={<Plus size={14} />} title={t('create.addHint')} onClick={() => void pickNewWallpapers()}>
          {t('create.addNew')}
        </ToolbarButton>
        <select
          value={sortBy ?? 'updatedAt'}
          onChange={(e) => { setSort((prev) => ({ ...prev, sortBy: e.target.value as LibraryFilters['sortBy'] })); }}
          className="rounded-lg bg-card px-3 py-2 text-sm text-gray-200 outline-none focus:ring-1 focus:ring-accent-500"
        >
          <option value="title">{t('library.sortName')}</option>
          <option value="updatedAt">{t('library.sortUpdated')}</option>
          <option value="createdAt">{t('library.sortAdded')}</option>
          <option value="fileSize">{t('library.sortSize')}</option>
          {videoOnly && <option value="duration">{t('library.sortDuration')}</option>}
          <option value="lastApplied">{t('library.sortLastApplied')}</option>
          <option value="appliedCount">{t('library.sortMostApplied')}</option>
        </select>
        <button
          onClick={() => { setSort((prev) => ({ ...prev, sortDir: prev.sortDir === 'asc' ? 'desc' : 'asc' })); }}
          title={sort.sortDir === 'asc' ? t('library.ascending') : t('library.descending')}
          className="rounded-lg bg-fg/5 px-2 py-2 text-sm text-gray-300 hover:bg-fg/10"
        >
          {sort.sortDir === 'asc' ? '↑' : '↓'}
        </button>
        <PageSizeSelect
          value={pageSize}
          onChange={setPageSize}
          label={(count) => t('library.perPage', { count })}
          className="rounded-lg bg-card px-3 py-2 text-sm text-gray-200 outline-none focus:ring-1 focus:ring-accent-500"
        />
        <PreviewSizeToggle value={previewSize} onChange={setPreviewSize} />
        {activeCount > 0 && <ResetFiltersButton onClick={() => { setFilterState(DEFAULT_STATE) }} />}
        <button
          onClick={() => { setShowActions((v) => !v) }}
          title={showActions ? t('library.actionsHide') : t('library.actionsShow')}
          aria-expanded={showActions}
          className="rounded-lg bg-fg/5 px-2 py-2 text-sm text-gray-300 hover:bg-fg/10"
        >
          {showActions ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
      </div>
      {showActions && (
        <div className="flex flex-wrap items-center gap-3">
          <ToolbarButton
            icon={<RefreshCw size={14} />}
            busy={runningTasks.has('scan-library')}
            disabled={runningTasks.has('scan-library')}
            title={t('library.scanHint')}
            onClick={handleScan}
          >
            {t('library.scan')}
          </ToolbarButton>
          <ToolbarButton
            icon={<Archive size={14} />}
            busy={runningTasks.has('scan-backups')}
            disabled={runningTasks.has('scan-backups') || !isBackupConfigured}
            title={isBackupConfigured ? t('library.scanBackupsHint') : t('backup.configureFirst')}
            onClick={handleScanBackups}
          >
            {t('library.scanBackups')}
          </ToolbarButton>
          <ToolbarButton
            icon={<WifiOff size={14} />}
            busy={runningTasks.has('check-unavailable')}
            disabled={runningTasks.has('check-unavailable')}
            title={t('library.checkUnavailableHint')}
            onClick={handleCheckUnavailable}
          >
            {t('library.checkUnavailable')}
          </ToolbarButton>
          <ToolbarButton
            icon={<ShieldCheck size={14} />}
            busy={runningTasks.has('verify-files')}
            disabled={runningTasks.has('verify-files')}
            title={t('verify.hint')}
            onClick={handleVerifyFiles}
          >
            {t('verify.action')}
          </ToolbarButton>
        </div>
      )}
    </div>
  )
}
