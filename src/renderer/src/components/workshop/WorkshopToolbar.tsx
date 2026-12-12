import clsx from 'clsx'
import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Download, ExternalLink, Upload, User, X } from 'lucide-react'
import type { WorkshopQueryType, WorkshopSource } from '@shared/types'
import { openPublish } from './PublishModal'
import PreviewSizeToggle from '../common/PreviewSizeToggle'
import { FiltersToggle, ResetFiltersButton, SearchInput, ToolbarButton } from '../common/GridControls'
import { usePersistentState } from '../../hooks/usePersistentState'
import type { PreviewSize } from '../../hooks/usePreviewSize'
import { openProfilePage } from '../../utils/steam'
import { t } from '../../i18n'
import type { DownloadSize } from './WorkshopContextMenu'
import type { PublishedRange, TrendWindow } from './workshopFilters'
import TrendWindowPicker from './TrendWindowPicker'
import PublishedRangePicker from './PublishedRangePicker'

interface Props {
  showFilters: boolean
  setShowFilters: (update: (open: boolean) => boolean) => void
  activeCount: number
  searchText: string
  setSearchText: (text: string) => void
  creatorFilter: string | null
  onClearCreatorFilter?: () => void
  source: WorkshopSource
  setSource: (source: WorkshopSource) => void
  activeSource: WorkshopSource
  queryType: WorkshopQueryType
  setQueryType: (type: WorkshopQueryType) => void
  trendWindow: TrendWindow | null
  setTrendWindow: (window: TrendWindow) => void
  publishedRange: PublishedRange | null
  setPublishedRange: (range: PublishedRange) => void
  previewSize: PreviewSize
  setPreviewSize: (size: PreviewSize) => void
  clearAll: () => void
  selection: Set<string>
  selectionSize: DownloadSize | null
  enqueueSubscribe: (ids: string[]) => void
}

function useLabelLevel(maxLevel: number) {
  const rowRef = useRef<HTMLDivElement>(null)
  const leftRef = useRef<HTMLDivElement>(null)
  const stepWidths = useRef<number[]>([])
  const [level, setLevel] = useState(0)

  useLayoutEffect(() => {
    const row = rowRef.current
    const left = leftRef.current
    if (!row || !left || maxLevel === 0) return
    const settle = () => {
      const wrapped = left.scrollWidth > left.clientWidth + 1
      const width = row.clientWidth
      if (wrapped && level < maxLevel) {
        stepWidths.current[level] = width
        setLevel(level + 1)
      } else if (!wrapped && level > 0 && width > (stepWidths.current[level - 1] ?? 0) + 8) {
        setLevel(level - 1)
      }
    }
    settle()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(settle)
    observer.observe(row)
    return () => { observer.disconnect() }
  }, [level, maxLevel])

  useLayoutEffect(() => {
    stepWidths.current = []
    setLevel(0)
  }, [maxLevel])

  return { rowRef, leftRef, level: Math.min(level, maxLevel) }
}

export default function WorkshopToolbar({
  showFilters,
  setShowFilters,
  activeCount,
  searchText,
  setSearchText,
  creatorFilter,
  onClearCreatorFilter,
  source,
  setSource,
  activeSource,
  queryType,
  setQueryType,
  trendWindow,
  setTrendWindow,
  publishedRange,
  setPublishedRange,
  previewSize,
  setPreviewSize,
  clearAll,
  selection,
  selectionSize,
  enqueueSubscribe
}: Props) {
  const [showActions, setShowActions] = usePersistentState('we-workshop-show-actions', false, (stored) => stored === true)
  const hasSelection = selection.size > 0
  const hasReset = activeCount > 0
  const labelSteps = (hasReset ? 1 : 0) + (hasSelection ? 2 : 0)
  const maxLevel = labelSteps + 4
  const { rowRef, leftRef, level } = useLabelLevel(maxLevel)
  const subscribeLevel = level - (hasReset ? 1 : 0)
  const zoomSteps = Math.max(0, level - labelSteps - 1)
  const zoom = zoomSteps >= 2 ? 0.8 : zoomSteps === 1 ? 0.9 : 1

  return (
    <>
      <div className="flex flex-col gap-3 border-b border-fg/5 px-4 py-3">
        <div ref={rowRef} className="flex items-start gap-3">
          <div
            ref={leftRef}
            style={{ zoom }}
            className={clsx('flex min-w-0 flex-1 items-center gap-3 whitespace-nowrap', level >= maxLevel && 'flex-wrap')}
          >
            <FiltersToggle open={showFilters} activeCount={activeCount} compact={level > labelSteps} onClick={() => { setShowFilters((v) => !v) }} />
            <SearchInput
              value={searchText}
              placeholder={t('workshop.searchPlaceholder')}
              title={t('workshop.searchHint')}
              onChange={setSearchText}
            />
            {!creatorFilter && (
              <select
                value={source}
                onChange={(e) => { setSource(e.target.value as WorkshopSource) }}
                className="rounded-lg bg-card px-3 py-2 text-sm text-gray-200 outline-none focus:ring-1 focus:ring-accent-500"
              >
                <option value="all">{t('workshop.sourceAll')}</option>
                <option value="subscribed">{t('workshop.sourceSubscribed')}</option>
                <option value="friendsFavorites">{t('workshop.sourceFriendsFavorites')}</option>
                <option value="friendsCreated">{t('workshop.sourceFriendsCreated')}</option>
                <option value="followed">{t('workshop.sourceFollowed')}</option>
              </select>
            )}
            <select
              value={queryType}
              disabled={activeSource !== 'all' && activeSource !== 'subscribed'}
              title={activeSource !== 'all' && activeSource !== 'subscribed' ? t('workshop.sourceFixedOrder') : undefined}
              onChange={(e) => { setQueryType(e.target.value as WorkshopQueryType) }}
              className="rounded-lg bg-card px-3 py-2 text-sm text-gray-200 outline-none focus:ring-1 focus:ring-accent-500 disabled:opacity-50"
            >
              <option value="RankedByVote">{t('workshop.sortTop')}</option>
              <option value="RankedByPublicationDate">{t('workshop.sortNewest')}</option>
              <option value="RankedByTrend">{t('workshop.sortTrending')}</option>
              <option value="RankedByTotalUniqueSubscriptions">{t('workshop.sortSubscribed')}</option>
              <option value="RankedByLastUpdatedDate">{t('workshop.sortUpdated')}</option>
            </select>
            {trendWindow !== null && <TrendWindowPicker value={trendWindow} onChange={setTrendWindow} />}
            {publishedRange !== null && <PublishedRangePicker value={publishedRange} onChange={setPublishedRange} />}
            <PreviewSizeToggle value={previewSize} onChange={setPreviewSize} />
            {hasReset && <ResetFiltersButton onClick={clearAll} compact={level >= 1} />}
          </div>
          <div style={{ zoom }} className="flex shrink-0 items-center gap-3 self-start">
            {hasSelection && (
              <>
                <span className="text-xs text-gray-500">{t('picker.selected', { count: selection.size })}</span>
                <button
                  onClick={() => { enqueueSubscribe([...selection]) }}
                  title={selectionSize?.title ?? t('workshop.allQueued')}
                  aria-label={t('workshop.subscribeSelection')}
                  className="flex items-center gap-1.5 rounded-lg bg-accent-600 px-3 py-2 text-sm text-white hover:bg-accent-500"
                >
                  <Download size={14} />
                  {subscribeLevel <= 0 && <span>{t('workshop.subscribeSelection')}</span>}
                  {subscribeLevel === 1 && <span>{t('subscribe.subscribe')}</span>}
                  {selectionSize && <span className="text-accent-200">({selectionSize.label})</span>}
                </button>
              </>
            )}
            <button
              onClick={() => { setShowActions((v) => !v) }}
              title={showActions ? t('library.actionsHide') : t('library.actionsShow')}
              aria-expanded={showActions}
              className="rounded-lg bg-fg/5 px-2 py-2 text-sm text-gray-300 hover:bg-fg/10"
            >
              {showActions ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
          </div>
        </div>
        {showActions && (
          <div className="flex flex-wrap items-center gap-3">
            <ToolbarButton icon={<Upload size={14} />} title={t('publish.hint')} onClick={() => { openPublish() }}>
              {t('publish.action')}
            </ToolbarButton>
          </div>
        )}
      </div>

      {creatorFilter && (
        <div className="flex items-center gap-2 border-b border-fg/5 bg-accent-600/10 px-4 py-2 text-xs text-accent-200">
          <User size={12} />
          <span>{t('workshop.creatorFilter')}</span>
          <button
            onClick={() => { openProfilePage(creatorFilter) }}
            className="flex items-center gap-1 rounded bg-fg/5 px-2 py-1 text-gray-300 hover:bg-fg/10"
          >
            <ExternalLink size={11} /> {t('workshop.viewProfile')}
          </button>
          <button
            onClick={() => onClearCreatorFilter?.()}
            className="ml-auto flex items-center gap-1 rounded bg-fg/5 px-2 py-1 text-gray-300 hover:bg-fg/10"
          >
            <X size={11} /> {t('common.clear')}
          </button>
        </div>
      )}
    </>
  )
}
