import { useState } from 'react'
import { toggle } from '../../utils/array'
import {
  WE_LIBRARY_AGE_RATINGS,
  WE_SHOW_ONLY,
  ALL_RESOLUTION_TAGS
} from '../../constants/weFilters'
import { CheckItem, FilterPanel, FilterSection, ResolutionFilterSection, TagFilterSection } from '../common/FilterPanel'
import { ReorderableSections } from '../common/Reorderable'
import type { MessageKey } from '@shared/i18n'
import { t, tagLabel } from '../../i18n'
import { LIBRARY_TYPES, SOURCES, type FlagKey, type LibraryFilterControls } from './libraryFilters'
import type { StatusCountKey } from './libraryMatch'
import type { useLibraryItems } from './useLibraryItems'

interface FlagRow<L> {
  flag: FlagKey
  label: L
  hint: MessageKey
  count: StatusCountKey
}

const STATUS_ROWS: FlagRow<MessageKey>[] = [
  { flag: 'failedOnly', label: 'subscribe.downloadFailed', hint: 'filters.failedHint', count: 'failed' },
  { flag: 'likedOnly', label: 'vote.liked', hint: 'filters.likedHint', count: 'liked' },
  { flag: 'dislikedOnly', label: 'borders.disliked', hint: 'filters.dislikedHint', count: 'disliked' },
  { flag: 'favoritesOnly', label: 'filters.favorites', hint: 'filters.favoritesHint', count: 'favorites' },
  { flag: 'unavailableOnly', label: 'filters.unavailable', hint: 'filters.unavailableHint', count: 'unavailable' },
  { flag: 'outdatedBackupOnly', label: 'filters.outdatedBackup', hint: 'filters.outdatedBackupHint', count: 'outdatedBackup' },
  { flag: 'damagedOnly', label: 'verify.damaged', hint: 'verify.damagedHint', count: 'damaged' }
]

const FEATURE_ROWS: FlagRow<string>[] = [
  { flag: 'hdrOnly', label: 'HDR', hint: 'filters.hdrHint', count: 'hdr' },
  { flag: 'hrtfOnly', label: 'HRTF', hint: 'filters.hrtfHint', count: 'hrtf' },
  { flag: 'h264Only', label: 'H.264', hint: 'filters.h264Hint', count: 'h264' },
  { flag: 'h265Only', label: 'H.265', hint: 'filters.h265Hint', count: 'h265' }
]

// genre/custom tags, too many to list without a search box
function TagsFilterSection({
  available,
  selected,
  onChange
}: {
  available: string[]
  selected: string[]
  onChange: (tags: string[]) => void
}) {
  const [search, setSearch] = useState('')
  const needle = search.toLowerCase()
  const filtered = available.filter(
    (tag) => tag.toLowerCase().includes(needle) || tagLabel(tag).toLowerCase().includes(needle)
  )

  return (
    <FilterSection title={t('filters.tags')} defaultOpen={false} activeCount={selected.length}>
      <input
        type="text"
        placeholder={t('filters.searchTags')}
        value={search}
        onChange={(e) => { setSearch(e.target.value) }}
        className="mb-1 w-full rounded bg-fg/5 px-2 py-1 text-xs text-gray-200 outline-none focus:ring-1 focus:ring-accent-500"
      />
      <div className="max-h-64 overflow-y-auto">
        {filtered.length === 0 && <p className="py-1 text-xs text-gray-600">{t('filters.noTags')}</p>}
        {filtered.map((tag) => (
          <CheckItem
            key={tag}
            label={tagLabel(tag)}
            checked={selected.includes(tag)}
            onChange={() => { onChange(toggle(selected, tag)) }}
          />
        ))}
      </div>
    </FilterSection>
  )
}

interface Props {
  controls: LibraryFilterControls
  items: ReturnType<typeof useLibraryItems>
}

export default function LibraryFilterPanel({ controls, items }: Props) {
  const { filterState, setFilter, toggleFlag, flagCount, featureCount } = controls
  const { statusCounts, unavailableNotBackedUp, showOnlyCounts, resolutionCounts, availableTags } = items

  return (
    <FilterPanel>
      <ReorderableSections
        storageKey="we-library-filter-order"
        sections={[
          { id: 'status', node: (
          <FilterSection title={t('filters.status')} activeCount={flagCount}>
            {STATUS_ROWS.map((row) => (
              <CheckItem
                key={row.flag}
                label={t(row.label)}
                title={
                  row.flag === 'unavailableOnly' && unavailableNotBackedUp.length > 0
                    ? t('filters.unavailableHintBackup', { count: unavailableNotBackedUp.length })
                    : t(row.hint)
                }
                count={statusCounts[row.count]}
                checked={filterState[row.flag]}
                onChange={() => { toggleFlag(row.flag) }}
              />
            ))}
          </FilterSection>
          ) },
          { id: 'features', node: (
          <FilterSection title={t('filters.features')} activeCount={featureCount}>
            {FEATURE_ROWS.map((row) => (
              <CheckItem
                key={row.flag}
                label={row.label}
                title={t(row.hint)}
                count={statusCounts[row.count]}
                checked={filterState[row.flag]}
                onChange={() => { toggleFlag(row.flag) }}
              />
            ))}
          </FilterSection>
          ) },
          { id: 'showOnly', node: (
          <FilterSection title={t('filters.showOnly')} defaultOpen={false} activeCount={filterState.showOnly.length}>
            {WE_SHOW_ONLY.map((item) => (
              <CheckItem
                key={item.tag}
                label={tagLabel(item.label)}
                count={showOnlyCounts.get(item.tag) ?? 0}
                checked={filterState.showOnly.includes(item.tag)}
                onChange={() => { setFilter('showOnly', toggle(filterState.showOnly, item.tag)) }}
              />
            ))}
          </FilterSection>
          ) },
          { id: 'type', node: (
          <TagFilterSection
            title={t('filters.type')}
            options={LIBRARY_TYPES}
            selected={filterState.types}
            onChange={(tags) => { setFilter('types', tags) }}
          />
          ) },
          { id: 'ageRating', node: (
          <TagFilterSection
            title={t('filters.ageRating')}
            options={WE_LIBRARY_AGE_RATINGS}
            selected={filterState.ageRatings}
            onChange={(tags) => { setFilter('ageRatings', tags) }}
          />
          ) },
          { id: 'source', node: (
          <TagFilterSection
            title={t('filters.source')}
            options={SOURCES}
            selected={filterState.sources}
            onChange={(tags) => { setFilter('sources', tags) }}
          />
          ) },
          { id: 'resolution', node: (
          <ResolutionFilterSection
            selected={filterState.resolutions}
            allTags={ALL_RESOLUTION_TAGS}
            counts={resolutionCounts}
            onChange={(resolutions) => { setFilter('resolutions', resolutions) }}
          />
          ) },
          { id: 'tags', node: (
          <TagsFilterSection
            available={availableTags}
            selected={filterState.genres}
            onChange={(tags) => { setFilter('genres', tags) }}
          />
          ) },
        ]}
      />
    </FilterPanel>
  )
}
