// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { WallpaperMeta } from '@shared/types'
import { installElectronApi } from '../../../test-utils/electronApi'
import { renderWithProviders } from '../../../test-utils/render'
import { t } from '../../../i18n'
import AudioReactivitySection from './AudioReactivitySection'
import EffectsSection from './EffectsSection'
import EngineFlagsSection from './EngineFlagsSection'
import LayersSection from './LayersSection'
import PropertiesSection from './PropertiesSection'
import type { SceneSectionProps } from './sidebarPersist'

function props(persist: SceneSectionProps['persist'] = () => Promise.resolve()): SceneSectionProps {
  return { id: '1', meta: { id: '1', type: 'scene' } as WallpaperMeta, localPath: '/w/1', stamp: 's', lweInstalled: true, live: true, persist, preview: () => undefined }
}

const list = ['1', '2', '3'].map((id) => ({ id, name: `item ${id}`, type: 'image', objectName: 'o' }))

describe('layers and effects', () => {
  it.each([
    ['layers', LayersSection, 'detail.layers', 'disabledObjects', 'enabledObjects'],
    ['effects', EffectsSection, 'detail.effects', 'disabledEffects', 'enabledEffects']
  ] as const)('takes every click on %s while the first one is applied', async (_name, Section, title, disabled, enabled) => {
    installElectronApi({ lwe: { listObjects: list, listEffects: list } })
    const ends: (() => void)[] = []
    const persist = vi.fn<SceneSectionProps['persist']>(() => new Promise<void>((r) => { ends.push(r) }))
    renderWithProviders(<Section {...props(persist)} />)
    fireEvent.click(await screen.findByText(t(title)))
    for (const { name } of list) fireEvent.click(await screen.findByText(name))
    expect(persist.mock.calls).toEqual([[{ [disabled]: ['1'], [enabled]: [] }]])
    ends[0]()
    await waitFor(() => { expect(persist).toHaveBeenLastCalledWith({ [disabled]: ['1', '2', '3'], [enabled]: [] }) })
  })
})

describe('AudioReactivitySection', () => {
  it('shows the default sensitivity from the settings for an untouched object', async () => {
    installElectronApi({
      config: { get: { defaultAudioSensitivity: 0.5 } },
      lwe: { listAudioObjects: [{ objectId: '7', objectName: 'bars', property: 'scale' }] }
    })
    renderWithProviders(<AudioReactivitySection {...props()} />)
    fireEvent.click(await screen.findByText(t('detail.audioReactivity')))
    expect(await screen.findByText('50%')).toBeTruthy()
  })
})

describe('PropertiesSection', () => {
  it('does not take an open shortcut editor to the next wallpaper', async () => {
    installElectronApi({ lwe: { listProperties: [{ name: 'key', text: 'Open', type: 'usershortcut', value: '' }], listApplications: [] } })
    const { rerender } = renderWithProviders(<PropertiesSection {...props()} />)
    fireEvent.click(await screen.findByText(t('detail.properties')))
    fireEvent.click(await screen.findByTitle(t('shortcut.assign')))
    expect(screen.getByText(t('common.save'))).toBeTruthy()
    rerender(<PropertiesSection {...props()} id="2" />)
    expect(screen.getByText('Open')).toBeTruthy()
    expect(screen.queryByText(t('common.save'))).toBeNull()
  })
})

describe('EngineFlagsSection', () => {
  it('keeps every change made while the first one is saved', async () => {
    installElectronApi({ config: { get: { engineFlagPresets: [] } } })
    const ends: (() => void)[] = []
    const onChange = vi.fn<(patch: Partial<WallpaperMeta>) => Promise<void>>(() => new Promise<void>((r) => { ends.push(r) }))
    renderWithProviders(<EngineFlagsSection id="1" flags={{ automute: true }} onChange={onChange} />)
    fireEvent.click(await screen.findByText(t('perf.title')))
    const pause = (await screen.findByText(t('perf.fullscreenApps'))).parentElement!.querySelector('select')!
    fireEvent.change(pause, { target: { value: 'off' } })
    expect(onChange.mock.calls).toEqual([[{ engineFlags: { automute: true, fullscreenPause: 'off' } }]])
    fireEvent.click(screen.getByText(t('common.reset')))
    fireEvent.change(pause, { target: { value: 'default' } })
    ends[0]()
    await waitFor(() => { expect(onChange).toHaveBeenLastCalledWith({ engineFlags: { fullscreenPause: 'default' } }) })
  })
})
