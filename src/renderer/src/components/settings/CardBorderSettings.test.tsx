// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { DEFAULT_CARD_BORDERS } from '@shared/cardBorders'
import { installElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import CardBorderSettings from './CardBorderSettings'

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
