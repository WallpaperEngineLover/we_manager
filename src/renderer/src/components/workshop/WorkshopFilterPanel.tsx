import clsx from 'clsx'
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
import type { TagCategory, WorkshopFilterState } from './workshopFilters'

interface Props {
  filters: WorkshopFilterState
  effective: Record<TagCategory, string[]>
  setFilter: <K extends keyof WorkshopFilterState>(key: K, value: WorkshopFilterState[K]) => void
  setFilters: (update: (prev: WorkshopFilterState) => WorkshopFilterState) => void
  statusFilterCount: number
  assetSelected: boolean
}

export default function WorkshopFilterPanel({ filters, effective, setFilter, setFilters, statusFilterCount, assetSelected }: Props) {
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
              className="w-full rounded bg-card px-1.5 py-1 text-xs text-gray-300 outline-none"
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
          { id: 'type', node: (
          <TagFilterSection
            title={t('filters.type')}
            options={WE_TYPES}
            selected={filters.types}
            activeCount={effective.types.length}
            onChange={(tags) => { setFilter('types', tags) }}
          />
          ) },
          { id: 'assetType', node:
          assetSelected && (
            <TagFilterSection
              title={t('filters.assetType')}
              options={WE_ASSET_TYPES}
              selected={filters.assetTypes}
              activeCount={effective.assetTypes.length}
              onChange={(tags) => { setFilter('assetTypes', tags) }}
            />
          )
          },
          { id: 'assetGenre', node:
          assetSelected && (
            <TagFilterSection
              title={t('filters.assetGenre')}
              defaultOpen={false}
              options={WE_ASSET_GENRES}
              selected={filters.assetGenres}
              activeCount={effective.assetGenres.length}
              onChange={(tags) => { setFilter('assetGenres', tags) }}
            />
          )
          },
          { id: 'scriptType', node:
          assetSelected && (
            <TagFilterSection
              title={t('filters.scriptType')}
              defaultOpen={false}
              options={WE_SCRIPT_TYPES}
              selected={filters.scriptTypes}
              activeCount={effective.scriptTypes.length}
              onChange={(tags) => { setFilter('scriptTypes', tags) }}
            />
          )
          },
          { id: 'ageRating', node: (
          <TagFilterSection
            title={t('filters.ageRating')}
            options={WE_AGE_RATINGS}
            selected={filters.ageRatings}
            activeCount={effective.ageRatings.length}
            onChange={(tags) => { setFilter('ageRatings', tags) }}
          />
          ) },
          { id: 'resolution', node: (
          <ResolutionFilterSection
            selected={filters.resolutions}
            allTags={ALL_RESOLUTION_TAGS}
            activeCount={effective.resolutions.length}
            onChange={(tags) => { setFilter('resolutions', tags) }}
          />
          ) },
          { id: 'genre', node: (
          <TagFilterSection
            title={t('filters.genre')}
            defaultOpen={false}
            options={WE_GENRES}
            selected={filters.genres}
            activeCount={effective.genres.length}
            onChange={(tags) => { setFilter('genres', tags) }}
          />
          ) },
        ]}
      />
    </FilterPanel>
  )
}
