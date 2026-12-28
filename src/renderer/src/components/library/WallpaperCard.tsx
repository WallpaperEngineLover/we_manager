import { memo } from 'react'
import type { WallpaperMeta } from '@shared/types'
import type { CardBorders } from '@shared/cardBorders'
import type { CardBadges } from '@shared/cardBadges'
import { sameCardProps, type CardSteamState } from '../../hooks/useCardBorders'
import type { PreviewSize } from '../../hooks/usePreviewSize'
import { GridCard } from '../common/GridCard'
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

export default memo(WallpaperCard, sameCardProps)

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
  const card = useWallpaperCard({ wallpaper, currentPlaylistId, isInCurrentPlaylist })

  const previewSrc = getPreviewSrc(wallpaper)
  const compact = previewSize !== 'big'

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

  const view = { wallpaper, card, previewSrc, backupProgress, featureBadges, actionButtons, playBlocked }

  return (
    <GridCard
      row={previewSize === 'list'}
      data-wallpaper-id={wallpaper.id}
      selected={selected}
      isDetailOpen={isDetailOpen}
      steam={steam}
      borders={borders}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('text/wallpaper-id', wallpaper.id)
        e.dataTransfer.effectAllowed = 'copy'
      }}
      onClick={(e) => { onSelect(wallpaper.id, e) }}
      onContextMenu={(e) => { onContextMenu(wallpaper.id, e) }}
    >
      {previewSize === 'list' ? (
        <WallpaperListRow {...view} />
      ) : (
        <WallpaperTile {...view} lweInstalled={lweInstalled} compact={compact} tiny={previewSize === 'small'} />
      )}
    </GridCard>
  )
}
