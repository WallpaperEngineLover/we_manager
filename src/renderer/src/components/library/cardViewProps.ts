import type { ReactNode } from 'react'
import type { WallpaperMeta } from '@shared/types'
import type { BackupProgress } from './useBackupProgress'
import type { WallpaperCardState } from './useWallpaperCard'

export interface CardViewProps {
  wallpaper: WallpaperMeta
  card: WallpaperCardState
  previewSrc: string | undefined
  backupProgress: BackupProgress | null
  featureBadges: ReactNode
  actionButtons: ReactNode
  playBlocked: boolean
}
