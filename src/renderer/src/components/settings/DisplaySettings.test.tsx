// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { installElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import { t } from '../../i18n'
import DisplaySettings from './DisplaySettings'

describe('DisplaySettings play screen', () => {
  it('says that play asks, while nothing is remembered', async () => {
    installElectronApi({ config: { get: { displayMode: 'per-screen', disabledScreens: [], playScreenDefault: null } } })
    renderWithProviders(<DisplaySettings screens={['DP-1', 'HDMI-1']} />)
    await screen.findByText(t('display.playScreenAsk'))
    expect(screen.queryByText(t('display.playScreenReset'))).toBeNull()
  })

  it('shows the remembered screen and asks again after the button', async () => {
    const fake = installElectronApi({ config: { get: { displayMode: 'per-screen', disabledScreens: [], playScreenDefault: 'DP-1' } } })
    renderWithProviders(<DisplaySettings screens={['DP-1', 'HDMI-1']} />)
    await screen.findByText(t('display.playScreenSet', { screen: 'DP-1' }))
    fireEvent.click(screen.getByText(t('display.playScreenReset')))
    await waitFor(() => { expect(fake.api.config.setPlayScreenDefault).toHaveBeenCalledWith(null) })
  })

  it('does not bother with it for a single screen or another mode', async () => {
    installElectronApi({ config: { get: { displayMode: 'shared', disabledScreens: [], playScreenDefault: 'DP-1' } } })
    renderWithProviders(<DisplaySettings screens={['DP-1', 'HDMI-1']} />)
    await screen.findByText(t('display.title'))
    expect(screen.queryByText(t('display.playScreenReset'))).toBeNull()
  })
})
