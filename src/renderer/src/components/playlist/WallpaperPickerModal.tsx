import { useCallback, useState } from 'react'
import type { WallpaperMeta } from '@shared/types'
import { useWallpaperPicker } from '../../hooks/queries'
import { Plus } from 'lucide-react'
import { FiltersToggle, ResetFiltersButton } from '../common/GridControls'
import LibraryFilterPanel from '../library/LibraryFilterPanel'
import { useWallpaperFilters } from '../library/useWallpaperFilters'
import { usePersistentState } from '../../hooks/usePersistentState'
import { PickerFrame, PickerSearch, PickerWallpapers } from '../common/PickerParts'
import { toggleInSet } from '../../utils/array'
import { t } from '../../i18n'

interface WallpaperPickerModalProps {
  excludeIds: Set<string>
  onAdd: (wallpaperIds: string[]) => void
  onClose: () => void
}

export default function WallpaperPickerModal({
  excludeIds,
  onAdd,
  onClose
}: WallpaperPickerModalProps) {
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())

  const keep = useCallback((w: WallpaperMeta) => !excludeIds.has(w.id), [excludeIds])
  const { matches, isLoading } = useWallpaperPicker(search, keep)
  const [showFilters, setShowFilters] = usePersistentState('we-picker-show-filters', false, (v) => v === true)
  const { controls, items } = useWallpaperFilters(matches, showFilters)

  function handleAdd() {
    if (selected.size === 0) return
    onAdd(Array.from(selected))
  }

  return (
    <PickerFrame title={t('picker.title')} wide={showFilters} onClose={onClose}>
      <div className="flex items-center gap-2 border-b border-fg/5 px-4 py-2">
        <FiltersToggle open={showFilters} activeCount={controls.activeCount} onClick={() => { setShowFilters((v) => !v) }} />
        <PickerSearch value={search} onChange={setSearch} />
        {controls.activeCount > 0 && <ResetFiltersButton onClick={controls.resetFilters} />}
      </div>

      <div className="flex min-h-0 flex-1">
        {showFilters && <LibraryFilterPanel controls={controls} items={items} />}
        <PickerWallpapers
          wallpapers={items.filtered}
          loading={isLoading}
          isSelected={(w) => selected.has(w.id)}
          onPick={(w) => { setSelected((prev) => toggleInSet(prev, w.id)) }}
        />
      </div>

      <div className="flex items-center justify-between border-t border-fg/5 px-4 py-3">
        <span className="text-xs text-gray-500">{t('picker.selected', { count: selected.size })}</span>
        <button
          onClick={handleAdd}
          disabled={selected.size === 0}
          className="flex items-center gap-2 rounded-lg bg-accent-600 px-4 py-2 text-sm font-medium text-white hover:bg-accent-500 disabled:opacity-50"
        >
          <Plus size={14} />
          {t('picker.add')}
        </button>
      </div>
    </PickerFrame>
  )
}
