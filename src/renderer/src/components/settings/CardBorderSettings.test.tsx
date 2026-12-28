// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { DEFAULT_CARD_BORDERS } from '@shared/cardBorders'
import { installElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import CardBorderSettings from './CardBorderSettings'

afterEach(() => { vi.useRealTimers() })

const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

it('keeps a change made while an earlier one is being saved', async () => {
  let saved: unknown = DEFAULT_CARD_BORDERS
  const { api } = installElectronApi({ config: { get: () => ({ cardBorders: saved }), setCardBorders: (next: unknown) => { saved = next } } })
  renderWithProviders(<CardBorderSettings />)
  const [liked, disliked, favorite] = await screen.findAllByRole('switch')
  const was = [liked, disliked, favorite].map((button) => button.getAttribute('aria-checked') === 'true')
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

  let finish!: () => void
  api.config.setCardBorders.mockImplementationOnce((next: unknown) => new Promise<void>((resolve) => { finish = () => { saved = next; resolve() } }))
  fireEvent.click(liked)
  await wait(260)
  fireEvent.click(disliked)
  await act(async () => { finish() })
  await wait(20)
  expect(disliked.getAttribute('aria-checked')).toBe(String(!was[1]))
  fireEvent.click(favorite)
  await wait(300)
  expect(saved).toMatchObject({ liked: { enabled: !was[0] }, disliked: { enabled: !was[1] }, favorite: { enabled: !was[2] } })
})

it('saves a change that was just made when the page is left', async () => {
  const { api } = installElectronApi({ config: { get: { cardBorders: DEFAULT_CARD_BORDERS } } })
  const { unmount } = renderWithProviders(<CardBorderSettings />)
  const [first] = await screen.findAllByRole('switch')
  fireEvent.click(first)
  expect(api.config.setCardBorders).not.toHaveBeenCalled()
  unmount()
  expect(api.config.setCardBorders).toHaveBeenCalledWith({
    ...DEFAULT_CARD_BORDERS,
    liked: { ...DEFAULT_CARD_BORDERS.liked, enabled: !DEFAULT_CARD_BORDERS.liked.enabled }
  })
})
