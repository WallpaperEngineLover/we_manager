// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, it } from 'vitest'
import { installElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import DefaultVolumeSetting from './DefaultVolumeSetting'

it('shows a save that failed and goes back to the saved volume', async () => {
  installElectronApi({ config: { get: { defaultWallpaperVolume: 64 }, setDefaultWallpaperVolume: () => Promise.reject(new Error('disk full')) } })
  renderWithProviders(<DefaultVolumeSetting />)
  await screen.findByText('50%')
  const slider = screen.getByRole('slider')
  fireEvent.pointerDown(slider)
  fireEvent.change(slider, { target: { value: '128' } })
  fireEvent.pointerUp(slider)
  expect(screen.getByText('100%')).toBeTruthy()
  await waitFor(() => { expect(document.body.textContent).toContain('disk full') })
  await screen.findByText('50%')
})
