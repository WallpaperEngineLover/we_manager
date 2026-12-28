import { Check, Loader2, Plus, RotateCw, Trash2, X, FolderOpen } from 'lucide-react'
import clsx from 'clsx'
import type { WallpaperMeta } from '@shared/types'
import type { CardSteamState } from '../../hooks/useCardBorders'
import { CardAction, LikeAction, SteamAction } from '../common/GridCard'
import { t } from '../../i18n'
import { isOwnFolder } from '@shared/ownWallpaper'
import { canUnsubscribe } from '../../utils/wallpaper'
import type { WallpaperCardState } from './useWallpaperCard'

interface Props {
  wallpaper: WallpaperMeta
  steam: CardSteamState
  compact: boolean
  card: WallpaperCardState
  currentPlaylistId: string | null
  isInCurrentPlaylist: boolean
}

export function RedownloadButton({ wallpaper, card, title }: { wallpaper: WallpaperMeta; card: WallpaperCardState; title?: string }) {
  return (
    <button
      onClick={(e) => void card.handleRedownload(e)}
      disabled={card.isRedownloading}
      title={title}
      className="flex items-center gap-1 rounded bg-accent-600/80 px-2 py-1 text-xs text-white transition-colors hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {card.isRedownloading ? <Loader2 size={11} className="animate-spin" /> : <RotateCw size={11} />}
      {wallpaper.downloadFailed ? t('subscribe.redownload') : t('verify.repair')}
    </button>
  )
}

export default function CardActionButtons({ wallpaper, steam, compact, card, currentPlaylistId, isInCurrentPlaylist }: Props) {
  const {
    unsubState,
    setUnsubState,
    setError,
    isAddingToPlaylist,
    handleAddToPlaylist,
    handleUnsubscribeClick,
    handleOpenLocally
  } = card
  const local = isOwnFolder(wallpaper)
  const removable = local || canUnsubscribe(wallpaper)

  return (
    <>
      <LikeAction
        id={wallpaper.id}
        isLiked={steam.isLiked}
        unavailable={wallpaper.unavailable}
        compact={compact}
        onError={setError}
      />
      <CardAction
        icon={isInCurrentPlaylist ? Check : Plus}
        label={isInCurrentPlaylist ? t('playlist.added') : t('playlist.add')}
        busy={isAddingToPlaylist}
        compact={compact}
        tone={isInCurrentPlaylist ? 'active' : 'default'}
        disabled={!currentPlaylistId || isAddingToPlaylist || isInCurrentPlaylist}
        title={
          !currentPlaylistId
            ? t('playlist.noneActive')
            : isInCurrentPlaylist
              ? t('playlist.alreadyInCurrent')
              : t('playlist.addToCurrent')
        }
        onClick={() => void handleAddToPlaylist()}
      />
      {removable && (unsubState === 'confirm' ? (
        <div className="flex items-center gap-1">
          {!compact && <span className="text-xs text-gray-400">{t('common.sure')}</span>}
          <button
            onClick={(e) => void handleUnsubscribeClick(e)}
            title={local ? t('localDelete.action') : t('subscribe.confirmUnsubscribe')}
            className={clsx('rounded bg-red-600/80 text-xs text-white hover:bg-red-600', compact ? 'p-1.5' : 'px-2 py-1')}
          >
            {compact ? <Check size={11} /> : t('common.yes')}
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); setUnsubState('idle') }}
            title={t('common.cancel')}
            className={clsx('rounded bg-fg/5 text-xs text-gray-400 hover:bg-fg/10', compact ? 'p-1.5' : 'px-2 py-1')}
          >
            {compact ? <X size={11} /> : t('common.no')}
          </button>
        </div>
      ) : (
        <CardAction
          icon={Trash2}
          label={local ? t('common.delete') : t('subscribe.unsubShort')}
          busy={unsubState === 'pending'}
          compact={compact}
          tone="danger"
          disabled={unsubState === 'pending'}
          title={local ? t('localDelete.hint') : t('subscribe.unsubscribeHint')}
          onClick={(e) => void handleUnsubscribeClick(e)}
        />
      ))}
      <SteamAction id={wallpaper.id} compact={compact} />
      <CardAction
        icon={FolderOpen}
        label={t('common.open')}
        compact={compact}
        disabled={!wallpaper.localPath}
        title={wallpaper.localPath ? t('library.openFolder') : t('library.noLocalFiles')}
        onClick={() => void handleOpenLocally()}
      />
    </>
  )
}
