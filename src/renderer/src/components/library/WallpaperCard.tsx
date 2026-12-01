import { memo } from 'react'
import type { WallpaperMeta } from '@shared/types'
import type { CardBorders } from '@shared/cardBorders'
import type { CardBadges } from '@shared/cardBadges'
import type { CardSteamState } from '../../hooks/useCardBorders'
import type { PreviewSize } from '../../hooks/usePreviewSize'
import { getPreviewSrc } from '../../utils/preview'
import CardActionButtons from './CardActionButtons'
import CardFeatureBadges, { hasFeatureBadges } from './CardFeatureBadges'
import WallpaperListRow from './WallpaperListRow'
import WallpaperTile from './WallpaperTile'
import { useWallpaperCard } from './useWallpaperCard'
import type { BackupProgress } from './useBackupProgress'

interface WallpaperCardProps {
  wallpaper: WallpaperMeta
  selected: boolean
  isDetailOpen: boolean
  lweInstalled: boolean
  steam: CardSteamState
  borders: CardBorders
  badges: CardBadges
  currentPlaylistId: string | null
  isInCurrentPlaylist: boolean
  previewSize: PreviewSize
  backupProgress: BackupProgress | null
  onSelect: (id: string, e: React.MouseEvent) => void
  onContextMenu: (id: string, e: React.MouseEvent) => void
}

function steamEqual(a: CardSteamState, b: CardSteamState): boolean {
  return (
    a.isLiked === b.isLiked &&
    a.isDisliked === b.isDisliked &&
    a.isFavorite === b.isFavorite &&
    a.voteError === b.voteError &&
    a.favoriteError === b.favoriteError
  )
}

// the grid builds a fresh `steam` object per card on every render, the rest is compared by reference
function sameProps(prev: WallpaperCardProps, next: WallpaperCardProps): boolean {
  if (!steamEqual(prev.steam, next.steam)) return false
  return (Object.keys(next) as (keyof WallpaperCardProps)[]).every((key) => key === 'steam' || Object.is(prev[key], next[key]))
}

export default memo(WallpaperCard, sameProps)

function WallpaperCard({
  wallpaper,
  selected,
  isDetailOpen,
  lweInstalled,
  steam,
  borders,
  badges,
  currentPlaylistId,
  isInCurrentPlaylist,
  previewSize,
  backupProgress,
  onSelect,
  onContextMenu
}: WallpaperCardProps) {
  const selectCard = (e: React.MouseEvent): void => { onSelect(wallpaper.id, e) }
  const openMenu = (e: React.MouseEvent): void => { onContextMenu(wallpaper.id, e) }
  const card = useWallpaperCard({ wallpaper, currentPlaylistId, isInCurrentPlaylist })

  const previewSrc = getPreviewSrc(wallpaper)
  const compact = previewSize !== 'big'
  const tiny = previewSize === 'small'

  const playBlocked = !lweInstalled || !!wallpaper.downloading || !!wallpaper.downloadFailed

  const actionButtons = (
    <CardActionButtons
      wallpaper={wallpaper}
      steam={steam}
      compact={compact}
      card={card}
      currentPlaylistId={currentPlaylistId}
      isInCurrentPlaylist={isInCurrentPlaylist}
    />
  )

  const featureBadges = hasFeatureBadges(wallpaper, badges) ? <CardFeatureBadges wallpaper={wallpaper} badges={badges} /> : null

  if (previewSize === 'list') {
    return (
      <WallpaperListRow
        wallpaper={wallpaper}
        selected={selected}
        isDetailOpen={isDetailOpen}
        steam={steam}
        borders={borders}
        card={card}
        previewSrc={previewSrc}
        backupProgress={backupProgress}
        featureBadges={featureBadges}
        actionButtons={actionButtons}
        playBlocked={playBlocked}
        onSelect={selectCard}
        onContextMenu={openMenu}
      />
    )
  }

  return (
    <WallpaperTile
      wallpaper={wallpaper}
      selected={selected}
      isDetailOpen={isDetailOpen}
      steam={steam}
      borders={borders}
      card={card}
      previewSrc={previewSrc}
      backupProgress={backupProgress}
      featureBadges={featureBadges}
      actionButtons={actionButtons}
      playBlocked={playBlocked}
      lweInstalled={lweInstalled}
      compact={compact}
      tiny={tiny}
      onSelect={selectCard}
      onContextMenu={openMenu}
    />
  )
}
