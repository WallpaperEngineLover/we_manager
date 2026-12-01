import type { ReactNode } from 'react'
import type { WallpaperMeta } from '@shared/types'
import type { CardBorders } from '@shared/cardBorders'
import type { CardSteamState } from '../../hooks/useCardBorders'
import type { BackupProgress } from './useBackupProgress'
import type { WallpaperCardState } from './useWallpaperCard'

export interface CardViewProps {
  wallpaper: WallpaperMeta
  selected: boolean
  isDetailOpen: boolean
  steam: CardSteamState
  borders: CardBorders
  card: WallpaperCardState
  previewSrc: string | undefined
  backupProgress: BackupProgress | null
  featureBadges: ReactNode
  actionButtons: ReactNode
  playBlocked: boolean
  onSelect: (e: React.MouseEvent) => void
  onContextMenu: (e: React.MouseEvent) => void
}
