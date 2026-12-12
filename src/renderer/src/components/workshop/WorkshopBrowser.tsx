import { useState, useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import WorkshopContextMenu, { type CtxMenu, type DownloadSize } from './WorkshopContextMenu'
import WorkshopFilterPanel from './WorkshopFilterPanel'
import WorkshopResultsFooter from './WorkshopResultsFooter'
import WorkshopToolbar from './WorkshopToolbar'
import { FetchingMore, ResultNotices, WorkshopGrid } from './WorkshopBrowserParts'
import { downloadSizeFor } from './workshopDownloadSize'
import { useWorkshopFilters, type AssetRequest } from './useWorkshopFilters'
import { useWorkshopResults } from './useWorkshopResults'
import DetailSidebar from '../common/DetailSidebar'
import { MarqueeOverlay } from '../common/GridControls'
import { usePreviewSize } from '../../hooks/usePreviewSize'
import { usePersistentState } from '../../hooks/usePersistentState'
import { useCardBorders, useCardSteamState } from '../../hooks/useCardBorders'
import { useLweInstalled } from '../../hooks/queries'
import { useApplyWallpaper, useUnsubscribe } from '../../hooks/useWallpaperActions'
import { useSelectableGrid } from '../../hooks/useSelectableGrid'
import { isSubscribedState, useSubscriptionQueue } from '../../hooks/useSubscriptionQueue'
import { useScrollTopOnChange } from '../../hooks/useScrollTopOnChange'

interface WorkshopBrowserProps {
  assetRequest?: AssetRequest
  creatorFilter?: string | null
  onClearCreatorFilter?: () => void
  onBrowseCreator?: (creatorSteamId: string) => void
}

export default function WorkshopBrowser({
  assetRequest = null,
  creatorFilter = null,
  onClearCreatorFilter,
  onBrowseCreator
}: WorkshopBrowserProps) {
  const queryClient = useQueryClient()
  const { entries: subscribeEntries, enqueue: enqueueSubscribe, clear: clearSubscribeEntries } =
    useSubscriptionQueue(() => void queryClient.invalidateQueries({ queryKey: ['library'] }))
  const [showFilters, setShowFilters] = usePersistentState('we-workshop-show-filters', true, (v) => v !== false)
  const [ctxMenu, setCtxMenu] = useState<CtxMenu | null>(null)
  const [previewSize, setPreviewSize] = usePreviewSize()
  const [detailId, setDetailId] = useState<string | null>(null)
  const steamStateOf = useCardSteamState()
  const cardBorders = useCardBorders()
  const lweInstalled = useLweInstalled()
  const applyWallpaper = useApplyWallpaper()
  const unsubscribe = useUnsubscribe()

  const controls = useWorkshopFilters(creatorFilter, assetRequest)
  const {
    searchText,
    setSearchText,
    queryType,
    setQueryType,
    trendWindow,
    setTrendWindow,
    publishedRange,
    setPublishedRange,
    source,
    setSource,
    activeSource,
    filters,
    setFilters,
    setFilter,
    effective,
    statusFilterCount,
    activeCount,
    clearAll,
    assetSelected
  } = controls
  const results = useWorkshopResults(creatorFilter, controls)
  const {
    isLoading,
    error,
    isFetchingNextPage,
    hasNextPage,
    itemById,
    playableSet,
    libraryIdSet,
    ignoredCreatorSet,
    toggleIgnoreCreator,
    page,
    setPage,
    pageSize,
    setPageSize,
    showIgnored,
    setShowIgnored,
    tagFiltered,
    totalFiltered,
    totalPages,
    safePage,
    totalResults,
    pageIgnoredItems,
    paginatedItems
  } = results

  async function unsubscribeIds(ids: string[]) {
    clearSubscribeEntries(ids)
    await unsubscribe(ids)
  }

  const downloadSize = (ids: string[]): DownloadSize | null => downloadSizeFor(ids, itemById, libraryIdSet, subscribeEntries)

  const paginatedIds = useMemo(() => paginatedItems.map((i) => i.publishedFileId), [paginatedItems])
  const {
    selectedIds: selection,
    selectForContextMenu,
    handleCardSelect,
    containerProps,
    marqueeRect
  } = useSelectableGrid({
    ids: paginatedIds,
    dataAttr: 'data-workshop-id',
    onOpenDetail: setDetailId
  })

  useScrollTopOnChange(containerProps.ref, page)
  const selectionSize = selection.size > 0 ? downloadSize([...selection]) : null

  function openCtxMenu(e: React.MouseEvent, itemId: string) {
    e.preventDefault()
    setCtxMenu({ x: e.clientX, y: e.clientY, ids: selectForContextMenu(itemId) })
  }

  const detailItem = detailId ? itemById.get(detailId) : undefined

  return (
    <div className="flex h-full flex-col">
      <WorkshopToolbar
        showFilters={showFilters}
        setShowFilters={setShowFilters}
        activeCount={activeCount}
        searchText={searchText}
        setSearchText={setSearchText}
        creatorFilter={creatorFilter}
        onClearCreatorFilter={onClearCreatorFilter}
        source={source}
        setSource={setSource}
        activeSource={activeSource}
        queryType={queryType}
        setQueryType={setQueryType}
        trendWindow={trendWindow}
        setTrendWindow={setTrendWindow}
        publishedRange={publishedRange}
        setPublishedRange={setPublishedRange}
        previewSize={previewSize}
        setPreviewSize={setPreviewSize}
        clearAll={clearAll}
        selection={selection}
        selectionSize={selectionSize}
        enqueueSubscribe={enqueueSubscribe}
      />

      <div className="flex flex-1 overflow-hidden">
        {showFilters && (
          <WorkshopFilterPanel
            filters={filters}
            effective={effective}
            setFilter={setFilter}
            setFilters={setFilters}
            statusFilterCount={statusFilterCount}
            assetSelected={assetSelected}
          />
        )}

        <div {...containerProps} className="relative flex-1 overflow-y-auto p-4 select-none">
          <ResultNotices isLoading={isLoading} error={error} empty={tagFiltered.length === 0} />
          <WorkshopGrid
            items={paginatedItems}
            selection={selection}
            detailId={detailId}
            ignoredCreatorSet={ignoredCreatorSet}
            playableSet={playableSet}
            steamStateOf={steamStateOf}
            borders={cardBorders}
            lweInstalled={lweInstalled}
            subscribeEntries={subscribeEntries}
            previewSize={previewSize}
            onSelect={handleCardSelect}
            onContextMenu={openCtxMenu}
            onPlay={(id) => applyWallpaper(id)}
            onSubscribe={(id) => { enqueueSubscribe([id]) }}
          />
          <MarqueeOverlay rect={marqueeRect} />
          <FetchingMore show={isFetchingNextPage} />
          <WorkshopResultsFooter
            pageIgnoredCount={pageIgnoredItems.length}
            showIgnored={showIgnored}
            setShowIgnored={setShowIgnored}
            totalFiltered={totalFiltered}
            totalResults={totalResults}
            pageSize={pageSize}
            setPageSize={setPageSize}
            safePage={safePage}
            totalPages={totalPages}
            hasNextPage={!!hasNextPage}
            setPage={setPage}
          />
        </div>

        {detailId && detailItem && (
          <DetailSidebar
            id={detailId}
            fallbackTitle={detailItem.title}
            fallbackPreviewUrl={detailItem.previewUrl}
            fallbackTags={detailItem.tags}
            fallbackAuthorSteamId={detailItem.creatorSteamId}
            isSubscribed={detailItem.isSubscribed || isSubscribedState(subscribeEntries.get(detailId)?.state)}
            canPlay={playableSet.has(detailId)}
            onClose={() => { setDetailId(null) }}
            onSubscribe={() => { enqueueSubscribe([detailId]) }}
            onUnsubscribe={() => unsubscribeIds([detailId])}
            onPlay={(screen) => applyWallpaper(detailId, screen)}
            onBrowseCreator={onBrowseCreator}
          />
        )}
      </div>

      {ctxMenu && (
        <WorkshopContextMenu
          menu={ctxMenu}
          onClose={() => { setCtxMenu(null) }}
          itemById={itemById}
          libraryIdSet={libraryIdSet}
          playableSet={playableSet}
          ignoredCreatorSet={ignoredCreatorSet}
          downloadSize={downloadSize}
          enqueueSubscribe={enqueueSubscribe}
          unsubscribeIds={unsubscribeIds}
          toggleIgnoreCreator={toggleIgnoreCreator}
          onBrowseCreator={onBrowseCreator}
        />
      )}
    </div>
  )
}
