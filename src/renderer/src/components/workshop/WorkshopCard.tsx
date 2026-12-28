import { memo } from 'react'
import clsx from 'clsx'
import { Download, Check, Loader2, Clock, AlertTriangle } from 'lucide-react'
import type { WorkshopItem } from '@shared/types'
import type { CardBorders } from '@shared/cardBorders'
import { sameCardProps, type CardSteamState } from '../../hooks/useCardBorders'
import { useBusy } from '../../hooks/useBusy'
import { isSubscribedState, type SubscribeState } from '../../hooks/useSubscriptionQueue'
import type { PreviewSize } from '../../hooks/usePreviewSize'
import { formatFileSize } from '../../utils/format'
import { CardPreview, CornerBadge, GridCard, LikeAction, PlayButton, ProgressBar, SteamAction } from '../common/GridCard'
import { t, formatNumber } from '../../i18n'

interface WorkshopCardProps {
  item: WorkshopItem
  selected: boolean
  isDetailOpen: boolean
  ignored: boolean
  steam: CardSteamState
  borders: CardBorders
  canPlay: boolean
  lweInstalled: boolean
  subscribeState?: SubscribeState
  downloadPercentage?: number
  previewSize: PreviewSize
  onSelect: (id: string, e: React.MouseEvent) => void
  onContextMenu: (e: React.MouseEvent, id: string) => void
  onPlay: (id: string) => Promise<void>
  onSubscribe: (id: string) => void
}

const STATUS_CLASS = 'flex h-7 w-7 items-center justify-center rounded-full'

function SubscribeBadge({ subscribed, state, onSubscribe }: { subscribed: boolean; state: SubscribeState | undefined; onSubscribe: (e: React.MouseEvent) => void }) {
  if (subscribed) {
    return (
      <div className={`${STATUS_CLASS} bg-green-600/80 text-white`} title={t('subscribe.subscribed')}>
        <Check size={14} />
      </div>
    )
  }
  if (state === 'queued') {
    return (
      <div className={`${STATUS_CLASS} bg-black/60 text-gray-300`} title={t('subscribe.queued')}>
        <Clock size={14} />
      </div>
    )
  }
  if (state === 'subscribing') {
    return (
      <div className={`${STATUS_CLASS} bg-black/60 text-accent-300`} title={t('subscribe.subscribing')}>
        <Loader2 size={14} className="animate-spin" />
      </div>
    )
  }
  if (state === 'subscribe-error') {
    return (
      <button
        onClick={onSubscribe}
        title={t('subscribe.failedRetry')}
        className={`${STATUS_CLASS} bg-red-600/80 text-white hover:bg-red-600`}
      >
        <AlertTriangle size={14} />
      </button>
    )
  }
  return (
    <button
      onClick={onSubscribe}
      className={`${STATUS_CLASS} bg-black/60 text-white opacity-0 transition-opacity hover:bg-accent-600 group-hover:opacity-100`}
    >
      <Download size={14} />
    </button>
  )
}

interface DownloadCornerProps {
  state: SubscribeState | undefined
  percentage: number | undefined
  position?: string
  onRetry: (e: React.MouseEvent) => void
}

function DownloadCorner({ state, percentage, position = 'bottom-2 right-2', onRetry }: DownloadCornerProps) {
  if (state === 'download-error') {
    return (
      <button
        onClick={onRetry}
        title={t('subscribe.downloadFailedRetry')}
        className={`absolute ${position} flex h-5 w-5 items-center justify-center rounded bg-red-600/80 text-white hover:bg-red-600`}
      >
        <AlertTriangle size={12} />
      </button>
    )
  }
  if (state !== 'download-queued' && state !== 'downloading') return null
  return (
    <CornerBadge
      className={`${position} bg-black/60 text-accent-300`}
      title={state === 'downloading' && percentage != null ? t('subscribe.downloadingPercent', { percent: percentage }) : t('subscribe.queuedDownload')}
    >
      {state === 'downloading' ? <Loader2 size={12} className="animate-spin" /> : <Clock size={12} />}
    </CornerBadge>
  )
}

export default memo(WorkshopCard, sameCardProps)

function WorkshopCard({
  item,
  selected,
  isDetailOpen,
  ignored,
  steam,
  borders,
  canPlay,
  lweInstalled,
  subscribeState,
  downloadPercentage,
  previewSize,
  onSelect,
  onContextMenu,
  onPlay,
  onSubscribe
}: WorkshopCardProps) {
  const id = item.publishedFileId
  const [isApplying, runPlay] = useBusy()
  const fileSizeLabel = formatFileSize(item.fileSize)
  const tiny = previewSize === 'small'
  const subscribed = item.isSubscribed || isSubscribedState(subscribeState)

  function handleSubscribe(e: React.MouseEvent) {
    e.stopPropagation()
    onSubscribe(id)
  }

  const downloadBar =
    subscribeState === 'downloading' && downloadPercentage != null ? (
      <ProgressBar percentage={downloadPercentage} className="absolute bottom-0 left-0 right-0 h-1 bg-black/40" />
    ) : null
  const stats = `${t('workshop.subscribers', { count: item.subscriptions, formatted: formatNumber(item.subscriptions) })}${fileSizeLabel ? ` · ${fileSizeLabel}` : ''}`

  const controls = (
    <>
    {canPlay && (
      <PlayButton
        busy={isApplying}
        ready={lweInstalled}
        disabled={isApplying || !lweInstalled}
        title={lweInstalled ? t('play.wallpaper') : t('play.installFirst')}
        onClick={() => void runPlay(() => onPlay(id))}
      />
    )}
    <SubscribeBadge subscribed={subscribed} state={subscribeState} onSubscribe={handleSubscribe} />
    </>
  )

  return (
    <GridCard
      row={previewSize === 'list'}
      data-workshop-id={id}
      selected={selected}
      isDetailOpen={isDetailOpen}
      steam={steam}
      borders={borders}
      onContextMenu={(e) => { onContextMenu(e, id) }}
      onClick={(e) => { onSelect(id, e) }}
    >
      {previewSize === 'list' ? (
        <>
          <div className="relative w-20 shrink-0">
            <CardPreview src={item.previewUrl} alt={item.title} dimmed={ignored} />
            {downloadBar}
          </div>
          <div className="min-w-0 flex-1 px-3 py-1">
            <h3 className="truncate text-sm font-medium text-gray-200" title={item.title}>
              {item.title}
            </h3>
            <p className="truncate text-[11px] text-gray-500">
              {stats}
              {ignored ? ` · ${t('workshop.ignored')}` : ''}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 pr-3" onClick={(e) => { e.stopPropagation() }}>
            <LikeAction id={id} isLiked={steam.isLiked} compact />
            <SteamAction id={id} compact />
            {isSubscribedState(subscribeState) && subscribeState !== 'done' && (
              <div className="relative h-5 w-5">
                <DownloadCorner state={subscribeState} percentage={downloadPercentage} position="inset-0" onRetry={handleSubscribe} />
              </div>
            )}
            {controls}
          </div>
        </>
      ) : (
        <>
          <CardPreview src={item.previewUrl} alt={item.title} dimmed={ignored}>
            {ignored && (
              <div className="absolute bottom-2 left-2 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-gray-300">
                {t('workshop.ignored')}
              </div>
            )}
            {downloadBar}
            <DownloadCorner state={subscribeState} percentage={downloadPercentage} onRetry={handleSubscribe} />
          </CardPreview>

          <div className={tiny ? 'p-2' : 'p-3'}>
            <h3 className={clsx('truncate font-medium text-gray-200', tiny ? 'text-xs' : 'text-sm')} title={item.title}>
              {item.title}
            </h3>
            {!tiny && (
              <p className="mt-1 text-xs text-gray-500">
                {stats}
              </p>
            )}
            <div className={clsx('flex items-center justify-start gap-1.5', tiny ? 'mt-1.5' : 'mt-2')}>
              <LikeAction id={id} isLiked={steam.isLiked} compact={tiny} />
              <SteamAction id={id} compact={tiny} />
            </div>
          </div>

          <div className="absolute right-2 top-2 flex items-center gap-1.5" onClick={(e) => { e.stopPropagation() }}>
            {controls}
          </div>
        </>
      )}
    </GridCard>
  )
}
