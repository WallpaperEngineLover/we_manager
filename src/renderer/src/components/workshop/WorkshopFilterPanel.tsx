import clsx from 'clsx'
import type { MessageKey } from '@shared/i18n'
import { CheckGroup, CheckItem, FilterPanel, FilterSection, ResolutionFilterSection, TagFilterSection } from '../common/FilterPanel'
import { ReorderableSections } from '../common/Reorderable'
import {
  WE_SHOW_ONLY,
  WE_ASSET_GENRES,
  WE_SCRIPT_TYPES,
  WE_TYPES,
  WE_ASSET_TYPES,
  WE_AGE_RATINGS,
  WE_GENRES,
  ALL_RESOLUTION_TAGS
} from '../../constants/weFilters'
import { t } from '../../i18n'
import type { WorkshopFilterControls } from './useWorkshopFilters'
import type { TagCategory, WorkshopFilterState } from './workshopFilters'

export default function WorkshopFilterPanel({ controls }: { controls: WorkshopFilterControls }) {
  const { filters, effective, setFilter, setFilters, statusFilterCount, assetSelected } = controls
  const tagSection = (key: TagCategory, title: MessageKey, options: string[], defaultOpen?: boolean) => (
    <TagFilterSection
      title={t(title)}
      defaultOpen={defaultOpen}
      options={options}
      selected={filters[key]}
      activeCount={effective[key].length}
      onChange={(tags) => { setFilter(key, tags) }}
    />
  )

  return (
    <FilterPanel>
      <div className="flex items-center justify-between">
        <span className="text-xs text-gray-500">{t('filters.match')}</span>
        <div className="flex rounded-md overflow-hidden text-xs">
          {(['or', 'and'] as const).map((mode) => (
            <button
              key={mode}
              onClick={() => { setFilter('filterMode', mode) }}
              className={clsx(
                'px-2.5 py-1 transition-colors',
                filters.filterMode === mode
                  ? 'bg-accent-600 text-white'
                  : 'bg-fg/5 text-gray-400 hover:text-gray-200'
              )}
            >
              {mode === 'or' ? t('filters.matchAny') : t('filters.matchAll')}
            </button>
          ))}
        </div>
      </div>
      <ReorderableSections
        storageKey="we-workshop-filter-order"
        sections={[
          { id: 'status', node: (
          <FilterSection
            title={t('filters.status')}
            activeCount={statusFilterCount}
          >
            <CheckItem
              label={t('filters.notDownloaded')}
              checked={filters.notDownloaded}
              onChange={() => { setFilter('notDownloaded', !filters.notDownloaded) }}
            />
            <CheckItem
              label={t('filters.notInLibrary')}
              title={t('filters.notInLibraryHint')}
              checked={filters.notInLibrary}
              onChange={() => { setFilter('notInLibrary', !filters.notInLibrary) }}
            />
            <CheckItem
              label={t('filters.notRated')}
              title={t('filters.notRatedHint')}
              checked={filters.notLiked && filters.notDisliked}
              indeterminate={filters.notLiked !== filters.notDisliked}
              onChange={() => {
                const on = !(filters.notLiked && filters.notDisliked)
                setFilters((prev) => ({ ...prev, notLiked: on, notDisliked: on }))
              }}
            />
            <CheckGroup>
              <CheckItem
                nested
                label={t('filters.notLiked')}
                checked={filters.notLiked}
                onChange={() => { setFilter('notLiked', !filters.notLiked) }}
              />
              <CheckItem
                nested
                label={t('filters.notDisliked')}
                checked={filters.notDisliked}
                onChange={() => { setFilter('notDisliked', !filters.notDisliked) }}
              />
            </CheckGroup>
            <CheckItem
              label={t('filters.notFavorited')}
              checked={filters.notFavorited}
              onChange={() => { setFilter('notFavorited', !filters.notFavorited) }}
            />
          </FilterSection>
          ) },
          { id: 'fileSize', node: (
          <FilterSection title={t('filters.fileSize')} activeCount={filters.sizeFilterMode !== 'none' ? 1 : 0}>
            <select
              value={filters.sizeFilterMode}
              onChange={(e) => { setFilter('sizeFilterMode', e.target.value as WorkshopFilterState['sizeFilterMode']) }}
              className="w-full rounded bg-card px-1.5 py-1 text-xs text-gray-300 outline-none focus:ring-1 focus:ring-accent-500"
            >
              <option value="none">{t('filters.anySize')}</option>
              <option value="lt">{t('filters.lessThan')}</option>
              <option value="gt">{t('filters.moreThan')}</option>
            </select>
            {filters.sizeFilterMode !== 'none' && (
              <div className="mt-1 flex items-center gap-1.5">
                <input
                  type="number"
                  min={0}
                  value={filters.sizeFilterMb}
                  onChange={(e) => { setFilter('sizeFilterMb', Math.max(0, Number(e.target.value) || 0)) }}
                  className="w-16 rounded bg-card px-1.5 py-1 text-xs text-gray-300 outline-none focus:ring-1 focus:ring-accent-500"
                />
                <span className="text-xs text-gray-500">MB</span>
              </div>
            )}
          </FilterSection>
          ) },
          { id: 'showOnly', node: (
          <TagFilterSection
            title={t('filters.showOnly')}
            defaultOpen={false}
            options={WE_SHOW_ONLY}
            selected={filters.showOnly}
            activeCount={filters.showOnly.length}
            onChange={(tags) => { setFilter('showOnly', tags) }}
          />
          ) },
          { id: 'type', node: tagSection('types', 'filters.type', WE_TYPES) },
          { id: 'assetType', node: assetSelected && tagSection('assetTypes', 'filters.assetType', WE_ASSET_TYPES) },
          { id: 'assetGenre', node: assetSelected && tagSection('assetGenres', 'filters.assetGenre', WE_ASSET_GENRES, false) },
          { id: 'scriptType', node: assetSelected && tagSection('scriptTypes', 'filters.scriptType', WE_SCRIPT_TYPES, false) },
          { id: 'ageRating', node: tagSection('ageRatings', 'filters.ageRating', WE_AGE_RATINGS) },
          { id: 'resolution', node: (
          <ResolutionFilterSection
            selected={filters.resolutions}
            allTags={ALL_RESOLUTION_TAGS}
            activeCount={effective.resolutions.length}
            onChange={(tags) => { setFilter('resolutions', tags) }}
          />
          ) },
          { id: 'genre', node: tagSection('genres', 'filters.genre', WE_GENRES, false) },
        ]}
      />
    </FilterPanel>
  )
}
