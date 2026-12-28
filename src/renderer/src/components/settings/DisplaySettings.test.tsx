// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { installElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import { t } from '../../i18n'
import DisplaySettings from './DisplaySettings'
import DisplayPanel from './DisplayPanel'
import { useDisplaySettings } from './useDisplaySettings'

function Panel() {
  return <DisplayPanel display={useDisplaySettings()} />
}

describe('the audio screen', () => {
  it('shows a saved monitor that is not connected', async () => {
    installElectronApi({ config: { get: { displayMode: 'shared', audioScreen: 'DP-2' } }, lwe: { listScreens: ['DP-1'] } })
    renderWithProviders(<Panel />)
    await screen.findByRole('option', { name: 'DP-1' })
    const select = screen.getByRole('option', { name: t('settings.allScreensDefault') }).parentElement as HTMLSelectElement
    expect(select.value).toBe('DP-2')
    expect(select.selectedOptions[0].textContent).toBe('DP-2')
  })
})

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

  it('does not let go of the last screen in use', async () => {
    const fake = installElectronApi({ config: { get: { displayMode: 'shared', disabledScreens: ['DP-1'], playScreenDefault: null } }, lwe: { mirroredScreens: [] } })
    renderWithProviders(<DisplaySettings screens={['DP-1', 'HDMI-1']} />)
    const last = (await screen.findByLabelText('HDMI-1')) as HTMLInputElement
    await waitFor(() => { expect(last.disabled).toBe(true) })
    expect(last.checked).toBe(true)
    fireEvent.click(screen.getByLabelText('DP-1'))
    await waitFor(() => { expect(fake.api.config.setDisabledScreens).toHaveBeenCalledWith([]) })
  })

  it('says why the mode could not be changed', async () => {
    const fake = installElectronApi({ config: { get: { displayMode: 'shared', disabledScreens: [], playScreenDefault: null } } })
    fake.api.config.setDisplayMode.mockRejectedValueOnce(new Error("Error invoking remote method 'config:set-display-mode': Error: engine stuck"))
    renderWithProviders(<DisplaySettings screens={['DP-1']} />)
    fireEvent.click(await screen.findByText(t('display.perScreen')))
    expect(await screen.findByText('engine stuck')).toBeTruthy()
  })

  it('does not bother with it for a single screen or another mode', async () => {
    installElectronApi({ config: { get: { displayMode: 'shared', disabledScreens: [], playScreenDefault: 'DP-1' } } })
    renderWithProviders(<DisplaySettings screens={['DP-1', 'HDMI-1']} />)
    await screen.findByText(t('display.title'))
    expect(screen.queryByText(t('display.playScreenReset'))).toBeNull()
  })
})
