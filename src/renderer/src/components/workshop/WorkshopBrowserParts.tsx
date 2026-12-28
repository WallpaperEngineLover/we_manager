import { Loader2 } from 'lucide-react'
import type { CardBorders } from '@shared/cardBorders'
import type { WorkshopItem } from '@shared/types'
import { hasErrorCode, ipcMessage } from '@shared/ipcError'
import WorkshopCard from './WorkshopCard'
import { previewGridStyle, type PreviewSize } from '../../hooks/usePreviewSize'
import type { CardSteamState } from '../../hooks/useCardBorders'
import { useStableCallback } from '../../hooks/useStableCallback'
import type { SubscribeEntry } from '../../hooks/useSubscriptionQueue'
import { LoadingSpinner } from '../common/GridControls'
import { t } from '../../i18n'

export function ResultNotices({ isLoading, error, empty, onRetry }: { isLoading: boolean; error: Error | null; empty: boolean; onRetry: () => void }) {
  return (
    <>
      {isLoading && <LoadingSpinner />}
      {error && (
        <div className="rounded-lg bg-red-900/20 p-4 text-sm text-red-400">
          <p className="font-medium">{t('workshop.loadFailed')}</p>
          <p className="mt-1 opacity-75">{ipcMessage(error)}</p>
          {hasErrorCode(error, 'steam-unavailable') && <p className="mt-2 text-xs opacity-60">{t('workshop.loadFailedHint')}</p>}
          <button onClick={onRetry} className="mt-3 rounded bg-fg/5 px-2.5 py-1 text-xs text-gray-300 hover:bg-fg/10">
            {t('detail.tryAgain')}
          </button>
        </div>
      )}
      {!isLoading && empty && !error && (
        <div className="flex h-40 items-center justify-center text-gray-500">{t('workshop.noResults')}</div>
      )}
    </>
  )
}

export function FetchingMore({ show }: { show: boolean }) {
  return show ? (
    <div className="mt-4 flex justify-center text-gray-500">
      <Loader2 size={20} className="animate-spin" />
    </div>
  ) : null
}

interface GridProps {
  items: WorkshopItem[]
  selection: Set<string>
  detailId: string | null
  ignoredCreatorSet: Set<string>
  playableSet: Set<string>
  steamStateOf: (id: string) => CardSteamState
  borders: CardBorders
  lweInstalled: boolean
  subscribeEntries: ReadonlyMap<string, SubscribeEntry>
  previewSize: PreviewSize
  onSelect: (id: string, e: React.MouseEvent) => void
  onContextMenu: (e: React.MouseEvent, id: string) => void
  onPlay: (id: string) => Promise<void>
  onSubscribe: (id: string) => void
}

export function WorkshopGrid({
  items,
  selection,
  detailId,
  ignoredCreatorSet,
  playableSet,
  steamStateOf,
  borders,
  lweInstalled,
  subscribeEntries,
  previewSize,
  onSelect,
  onContextMenu,
  onPlay,
  onSubscribe
}: GridProps) {
  const select = useStableCallback(onSelect)
  const openMenu = useStableCallback(onContextMenu)
  const play = useStableCallback(onPlay)
  const subscribe = useStableCallback(onSubscribe)
  return (
    <div className="grid gap-4" style={previewGridStyle(previewSize)}>
      {items.map((item) => {
        const id = item.publishedFileId
        const entry = subscribeEntries.get(id)
        return (
          <WorkshopCard
            key={id}
            item={item}
            selected={selection.has(id)}
            isDetailOpen={detailId === id}
            ignored={ignoredCreatorSet.has(item.creatorSteamId)}
            steam={steamStateOf(id)}
            borders={borders}
            canPlay={playableSet.has(id)}
            lweInstalled={lweInstalled}
            subscribeState={entry?.state}
            downloadPercentage={entry?.percentage}
            previewSize={previewSize}
            onSelect={select}
            onContextMenu={openMenu}
            onPlay={play}
            onSubscribe={subscribe}
          />
        )
      })}
    </div>
  )
}
