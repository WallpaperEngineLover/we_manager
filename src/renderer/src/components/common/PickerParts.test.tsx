// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import type { WallpaperMeta } from '@shared/types'
import { installElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import { PickerWallpapers } from './PickerParts'

it('shows a big library in portions, the next one near the end of the list', () => {
  installElectronApi()
  const wallpapers = Array.from({ length: 320 }, (_, i) => ({ id: String(i), title: `W${i}`, type: 'scene' }) as WallpaperMeta)
  const { container } = renderWithProviders(<PickerWallpapers wallpapers={wallpapers} loading={false} isSelected={() => false} onPick={() => {}} />)
  const list = container.querySelector('.overflow-y-auto')!
  const scrolledTo = (scrollTop: number) => {
    for (const [key, value] of Object.entries({ scrollHeight: 5000, clientHeight: 500 })) Object.defineProperty(list, key, { configurable: true, value })
    fireEvent.scroll(list, { target: { scrollTop } })
    return screen.getAllByRole('button').length
  }
  expect(screen.getAllByRole('button')).toHaveLength(150)
  expect(scrolledTo(100)).toBe(150)
  expect(scrolledTo(4400)).toBe(300)
  expect(scrolledTo(4500)).toBe(320)
})
