// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import type { MouseEvent } from 'react'
import type { WallpaperMeta } from '@shared/types'
import { DEFAULT_CARD_BADGES } from '@shared/cardBadges'
import { DEFAULT_CARD_BORDERS } from '@shared/cardBorders'
import WallpaperCard from './WallpaperCard'

const m = vi.hoisted(() => ({ cardRuns: 0, select: undefined as undefined | ((e: unknown) => void) }))

vi.mock('./useWallpaperCard', () => ({
  useWallpaperCard: () => {
    m.cardRuns++
    return {}
  }
}))
vi.mock('./CardActionButtons', () => ({ default: () => null }))
vi.mock('./CardFeatureBadges', () => ({ default: () => null, hasFeatureBadges: () => false }))
vi.mock('./WallpaperListRow', () => ({ default: () => null }))
vi.mock('./WallpaperTile', () => ({
  default: (props: { onSelect: (e: unknown) => void }) => {
    m.select = props.onSelect
    return null
  }
}))

const wallpaper = { id: 'w1', title: 'T', type: 'scene', source: 'workshop', tags: [], localPath: '/lib/w1' } as unknown as WallpaperMeta
const steam = { isLiked: false, isDisliked: false, isFavorite: false, voteError: undefined, favoriteError: undefined }

function card(overrides: Partial<React.ComponentProps<typeof WallpaperCard>> = {}) {
  return (
    <WallpaperCard
      wallpaper={wallpaper}
      selected={false}
      isDetailOpen={false}
      lweInstalled
      steam={{ ...steam }}
      borders={DEFAULT_CARD_BORDERS}
      badges={DEFAULT_CARD_BADGES}
      currentPlaylistId={null}
      isInCurrentPlaylist={false}
      previewSize="big"
      backupProgress={null}
      onSelect={onSelect}
      onContextMenu={onContextMenu}
      {...overrides}
    />
  )
}

const onSelect = vi.fn<(id: string, e: MouseEvent) => void>()
const onContextMenu = vi.fn<(id: string, e: MouseEvent) => void>()

describe('WallpaperCard memo', () => {
  it('skips a render when only the steam object identity changes, redraws when its content does', () => {
    m.cardRuns = 0
    const view = render(card())
    expect(m.cardRuns).toBe(1)
    view.rerender(card())
    expect(m.cardRuns).toBe(1)
    view.rerender(card({ steam: { ...steam, isLiked: true } }))
    expect(m.cardRuns).toBe(2)
    view.rerender(card({ selected: true }))
    expect(m.cardRuns).toBe(3)
  })

  it('hands its own id to the shared select handler', () => {
    render(card())
    const event = {} as MouseEvent
    m.select?.(event)
    expect(onSelect).toHaveBeenCalledWith('w1', event)
  })
})
