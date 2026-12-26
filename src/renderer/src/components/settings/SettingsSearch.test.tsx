// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { installElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import Advanced from '../common/Advanced'
import SettingsCard from './SettingsCard'
import { t } from '../../i18n'
import type { SettingsTab } from './SettingsTabs'

let SettingsSearch: typeof import('./SettingsSearch').default
beforeAll(async () => {
  window.matchMedia = vi.fn<(query: string) => MediaQueryList>(() => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }) as never)
  SettingsSearch = (await import('./SettingsSearch')).default
})

const panel = (tab: SettingsTab) => (
  <div className="settings-sections">
    {tab === 'library' && (
      <>
        <SettingsCard title="Backup folder" hint="Where copies go"><input placeholder="Not configured" /></SettingsCard>
        <Advanced><SettingsCard title="RGB lighting">Größe</SettingsCard></Advanced>
      </>
    )}
    {tab === 'system' && <SettingsCard title="Tray icon">x</SettingsCard>}
  </div>
)
const visible = (text: string) => {
  let element: HTMLElement | null = screen.queryByText(text)
  if (!element) return false
  for (; element; element = element.parentElement) if (element.style.display === 'none') return false
  return true
}

function search(query: string) {
  installElectronApi()
  return renderWithProviders(<SettingsSearch query={query} panel={panel} />)
}

describe('searching the settings', () => {
  it('finds hints, placeholders and advanced settings, in any case and order', async () => {
    const { unmount } = search('COPIES backup')
    await waitFor(() => { expect(visible('Tray icon')).toBe(false) })
    expect(visible('Backup folder')).toBe(true)
    expect(visible('RGB lighting')).toBe(false)
    unmount()
    const second = search('configured')
    expect(visible('Backup folder')).toBe(true)
    second.unmount()
    search('grosse'.replace('ss', 'ß'))
    expect(visible('RGB lighting')).toBe(true)
  })

  it('shows a whole page by its name and says when nothing fits', () => {
    const { unmount } = search(t('settings.tab.library'))
    expect(visible('Backup folder')).toBe(true)
    expect(visible('RGB lighting')).toBe(true)
    unmount()
    search('zzz')
    expect(screen.getByText(t('settings.searchEmpty'))).toBeTruthy()
    fireEvent.click(document.body)
    expect(visible('Tray icon')).toBe(false)
  })
})
