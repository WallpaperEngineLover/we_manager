// @vitest-environment jsdom
import { screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { DEFAULT_LEDS } from '@shared/leds'
import { installElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import { t } from '../../i18n'
import LedSettings from './LedSettings'

it.each([
  ['192.168.1.20:67420', true],
  ['[::1]:6742', true],
  [' led.local:6743 ', false],
  ['led.local', false]
])('says when %s is not used', async (server, refused) => {
  installElectronApi({ config: { get: { leds: { ...DEFAULT_LEDS, enabled: true, server } } } })
  renderWithProviders(<LedSettings />)
  await screen.findByText(t('settings.ledsServer'))
  const note = screen.queryByText(t('settings.ledsBadServer', { server: DEFAULT_LEDS.server }))
  expect(note !== null).toBe(refused)
})
