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
  assetRequest: AssetRequest
  creatorFilter: string | null
  onClearCreatorFilter: () => void
  onBrowseCreator: (creatorSteamId: string) => void
}

export default function WorkshopBrowser({ assetRequest, creatorFilter, onClearCreatorFilter, onBrowseCreator }: WorkshopBrowserProps) {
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
  const results = useWorkshopResults(creatorFilter, controls)
  const {
    isLoading,
    error,
    isFetchingNextPage,
    itemById,
    playableSet,
    libraryIdSet,
    ignoredCreatorSet,
    toggleIgnoreCreator,
    page,
    tagFiltered,
    showIgnored,
    paginatedItems
  } = results

  async function unsubscribeIds(ids: string[]) {
    clearSubscribeEntries(ids)
    await unsubscribe(ids)
  }

  const downloadSize = (ids: string[]): DownloadSize | null => downloadSizeFor(ids, itemById, libraryIdSet, subscribeEntries)

  const paginatedIds = useMemo(() => paginatedItems.map((i) => i.publishedFileId), [paginatedItems])
  const shownIds = useMemo(
    () => new Set(tagFiltered.filter((i) => showIgnored || !ignoredCreatorSet.has(i.creatorSteamId)).map((i) => i.publishedFileId)),
    [tagFiltered, showIgnored, ignoredCreatorSet]
  )
  const {
    selectedIds: selection,
    selectForContextMenu,
    handleCardSelect,
    containerProps,
    marquee
  } = useSelectableGrid({
    ids: paginatedIds,
    shownIds,
    dataAttr: 'data-workshop-id',
    onOpenDetail: setDetailId
  })

  useScrollTopOnChange(containerProps.ref, page)
  const selectionSize = selection.size > 0 ? downloadSize([...selection]) : null

  function openCtxMenu(e: React.MouseEvent, itemId: string) {
    e.preventDefault()
    setCtxMenu({ x: e.clientX, y: e.clientY, ids: selectForContextMenu(itemId) })
  }

  function retry() {
    if (results.allItems.length > 0) void results.fetchNextPage()
    else void results.refetch()
  }

  const detailItem = detailId ? itemById.get(detailId) : undefined

  return (
    <div className="flex h-full flex-col">
      <WorkshopToolbar
        controls={controls}
        showFilters={showFilters}
        setShowFilters={setShowFilters}
        creatorFilter={creatorFilter}
        onClearCreatorFilter={onClearCreatorFilter}
        previewSize={previewSize}
        setPreviewSize={setPreviewSize}
        selection={selection}
        selectionSize={selectionSize}
        enqueueSubscribe={enqueueSubscribe}
      />

      <div className="flex flex-1 overflow-hidden">
        {showFilters && <WorkshopFilterPanel controls={controls} />}

        <div {...containerProps} className="relative flex-1 overflow-y-auto p-4 select-none">
          <ResultNotices
            isLoading={isLoading}
            error={error}
            empty={tagFiltered.length === 0 && !results.mayFindMore}
            onRetry={retry}
          />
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
            onPlay={applyWallpaper}
            onSubscribe={(id) => { enqueueSubscribe([id]) }}
          />
          <MarqueeOverlay marquee={marquee} />
          <FetchingMore show={isFetchingNextPage} />
          <WorkshopResultsFooter results={results} />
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
