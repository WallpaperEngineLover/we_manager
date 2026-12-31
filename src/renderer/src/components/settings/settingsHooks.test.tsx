// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installElectronApi, type FakeElectronApi } from '../../test-utils/electronApi'
import { renderHookWithProviders } from '../../test-utils/render'
import { patchConfig, useConfig } from '../../hooks/queries'
import { useDesktopIconsSettings } from './useDesktopIconsSettings'
import { useDisplaySettings } from './useDisplaySettings'
import { useFpsSettings } from './useFpsSettings'
import { useLibrarySettings } from './useLibrarySettings'
import { useSystemSettings } from './useSystemSettings'

let fake: FakeElectronApi

beforeEach(() => { fake = installElectronApi() })
afterEach(() => { vi.useRealTimers() })

function installConfig(extra: Record<string, unknown> = {}, api: Record<string, Record<string, unknown>> = {}) {
  const saved: Record<string, unknown> = {
    audioScreen: 'DP-1', ambientVolume: 40, defaultAudioSensitivity: 1.5, workshopPath: null, defaultWorkshopPath: '/default', backupPath: null,
    autoUnsubscribeAfterBackup: true, steamIdentity: 'standalone', trayEnabled: true, autostartSupported: true, autostartCompositorLine: 'exec x',
    autostartEnabled: false, autostartMinimized: true, autostartPlaylistId: 'pl', defaultFps: 30, recommendedFpsEnabled: true, recommendedWebFpsEnabled: false, ...extra
  }
  const store = (key: string) => (value: unknown) => { saved[key] = value }
  fake = installElectronApi({
    ...api,
    config: {
      get: () => ({ ...saved }),
      setAudioScreen: store('audioScreen'), setAmbientVolume: store('ambientVolume'), setDefaultAudioSensitivity: store('defaultAudioSensitivity'),
      setWorkshopPath: store('workshopPath'), setBackupPath: store('backupPath'), setAutoUnsubscribeAfterBackup: store('autoUnsubscribeAfterBackup'),
      setSteamIdentity: store('steamIdentity'), setTrayEnabled: store('trayEnabled'), setDefaultFps: store('defaultFps'),
      setRecommendedFpsEnabled: store('recommendedFpsEnabled'), setRecommendedWebFpsEnabled: store('recommendedWebFpsEnabled'),
      setAutostart: (enabled: unknown, minimized: unknown, playlistId: unknown) => { Object.assign(saved, { autostartEnabled: enabled, autostartMinimized: minimized, autostartPlaylistId: playlistId }) },
      ...api.config
    }
  })
}

async function open<T>(hook: () => T) {
  const view = renderHookWithProviders(() => ({ config: useConfig(), hook: hook() }))
  await waitFor(() => { expect(view.result.current.config).toBeTruthy() })
  return { client: view.client, get current() { return view.result.current.hook } }
}

async function save(field: () => { edit: (text: string) => void; submit: () => Promise<void> }, text: string) {
  act(() => { field().edit(text) })
  await act(async () => { await field().submit() })
}

describe('useDisplaySettings', () => {
  beforeEach(() => { installConfig({}, { lwe: { listScreens: ['DP-1', 'HDMI-1'] } }) })

  it('lists the screens and shows the config', async () => {
    const view = await open(useDisplaySettings)
    await waitFor(() => { expect(view.current.screens).toEqual(['DP-1', 'HDMI-1']) })
    expect(view.current).toMatchObject({ audioScreen: 'DP-1', ambientVolume: { text: '40' }, audioSensitivity: { text: '150' } })
  })

  it('stores the audio screen and tells the running engines', async () => {
    const view = await open(useDisplaySettings)
    await act(async () => { await view.current.handleAudioScreenChange('HDMI-1') })
    expect(fake.api.config.setAudioScreen).toHaveBeenCalledWith('HDMI-1')
    expect(fake.api.lwe.hotswapSettings).toHaveBeenCalledWith({ audioScreen: 'HDMI-1' })
    await waitFor(() => { expect(view.current.audioScreen).toBe('HDMI-1') })
    await act(async () => { await view.current.handleAudioScreenChange(null) })
    expect(fake.api.lwe.hotswapSettings).toHaveBeenLastCalledWith({ audioScreen: '' })
  })

  it('refreshes the screens', async () => {
    const view = await open(useDisplaySettings)
    for (const key of ['mirrored-screens', 'display-targets']) view.client.setQueryData([key], ['HDMI-1'])
    fake.api.lwe.listScreens.mockResolvedValue(['DP-2'])
    await act(async () => { await view.current.handleRefreshScreens() })
    expect(view.current.screens).toEqual(['DP-2'])
    expect(view.current.screensRefreshing).toBe(false)
    for (const key of ['mirrored-screens', 'display-targets']) expect(view.client.getQueryState([key])?.isInvalidated).toBe(true)
  })

  it('saves a valid ambient volume, an empty one as none, and rejects the rest', async () => {
    const view = await open(useDisplaySettings)
    await save(() => view.current.ambientVolume, '64')
    expect(fake.api.config.setAmbientVolume).toHaveBeenCalledWith(64)
    expect(fake.api.lwe.hotswapSettings).toHaveBeenCalledWith({ ambientVolume: 64 })
    expect(view.current.ambientVolume).toMatchObject({ saved: true, text: '64' })
    await save(() => view.current.ambientVolume, '')
    expect(fake.api.config.setAmbientVolume).toHaveBeenLastCalledWith(null)
    expect(fake.api.lwe.hotswapSettings).toHaveBeenCalledTimes(1)
    expect(view.current.ambientVolume.text).toBe('')
    for (const bad of ['129', '-1', 'abc']) {
      await save(() => view.current.ambientVolume, bad)
      expect(view.current.ambientVolume).toMatchObject({ text: bad, saved: false, refused: true })
    }
    act(() => { view.current.ambientVolume.edit('12') })
    expect(view.current.ambientVolume.refused).toBe(false)
    expect(fake.api.config.setAmbientVolume).toHaveBeenCalledTimes(2)
  })

  it('keeps what is typed while the field is still being saved', async () => {
    const view = await open(useDisplaySettings)
    let taken!: () => void
    fake.api.lwe.hotswapSettings.mockImplementationOnce(() => new Promise<void>((resolve) => { taken = resolve }))
    act(() => { view.current.ambientVolume.edit('64') })
    let done!: Promise<void>
    act(() => { done = view.current.ambientVolume.submit() })
    await waitFor(() => { expect(fake.api.lwe.hotswapSettings).toHaveBeenCalled() })
    act(() => { view.current.ambientVolume.edit('70') })
    await act(async () => { taken(); await done })
    await waitFor(() => { expect(view.client.getQueryData(['config'])).toMatchObject({ ambientVolume: 64 }) })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)) })
    expect(view.current.ambientVolume.text).toBe('70')
  })

  it('saves the audio sensitivity as a multiplier and hotswaps it for all', async () => {
    const view = await open(useDisplaySettings)
    await save(() => view.current.audioSensitivity, '120')
    expect(fake.api.config.setDefaultAudioSensitivity).toHaveBeenCalledWith(1.2)
    expect(fake.api.lwe.hotswapSettings).toHaveBeenCalledWith({ audioSensitivity: { '*': 1.2 } })
    await save(() => view.current.audioSensitivity, '201')
    expect(fake.api.config.setDefaultAudioSensitivity).toHaveBeenCalledTimes(1)
  })

  it('forgets the "saved" mark after two seconds', async () => {
    const view = await open(useDisplaySettings)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    act(() => { view.current.ambientVolume.edit('5') })
    let done: Promise<void>
    act(() => { done = view.current.ambientVolume.submit() })
    await act(async () => { await vi.advanceTimersByTimeAsync(100); await done })
    expect(view.current.ambientVolume.saved).toBe(true)
    await act(async () => { await vi.advanceTimersByTimeAsync(2100) })
    expect(view.current.ambientVolume.saved).toBe(false)
  })
})

describe('useLibrarySettings', () => {
  beforeEach(() => { installConfig() })

  it('shows the default workshop folder until one is saved', async () => {
    const fresh = await open(useLibrarySettings)
    expect(fresh.current).toMatchObject({ workshopFolder: { text: '/default' }, backupFolder: { text: '' }, autoUnsubscribe: { on: true }, steamIdentity: 'standalone' })
    installConfig({ workshopPath: '/mine', backupPath: '/b' })
    const set = await open(useLibrarySettings)
    expect(set.current).toMatchObject({ workshopFolder: { text: '/mine' }, backupFolder: { text: '/b' } })
  })

  it('browses for the folders and keeps the old one when cancelled', async () => {
    installConfig({}, { config: { pickFolder: '/picked' } })
    const view = await open(useLibrarySettings)
    await act(async () => { await view.current.workshopFolder.browse() })
    expect(view.current.workshopFolder.text).toBe('/picked')
    fake.api.config.pickFolder.mockResolvedValueOnce(null)
    await act(async () => { await view.current.backupFolder.browse() })
    expect(view.current.backupFolder.text).toBe('')
  })

  it('says why a folder is refused until another one is entered', async () => {
    const view = await open(useLibrarySettings)
    fake.api.config.setBackupPath.mockRejectedValueOnce(new Error("Error invoking remote method 'config:set-backup-path': Error: not this one"))
    await save(() => view.current.backupFolder, '/ws')
    expect(view.current.backupFolder).toMatchObject({ error: 'not this one', saved: false, text: '/ws' })
    act(() => { view.current.backupFolder.edit('/b') })
    expect(view.current.backupFolder.error).toBeNull()
  })

  it('saves the paths and the identity, and flips the auto unsubscribe', async () => {
    const view = await open(useLibrarySettings)
    await save(() => view.current.workshopFolder, '/w')
    await save(() => view.current.backupFolder, '/b')
    expect(fake.api.config.setWorkshopPath).toHaveBeenCalledWith('/w')
    expect(fake.api.config.setBackupPath).toHaveBeenCalledWith('/b')
    expect(view.current.workshopFolder.saved && view.current.backupFolder.saved).toBe(true)
    await act(async () => { await view.current.autoUnsubscribe.toggle() })
    expect(fake.api.config.setAutoUnsubscribeAfterBackup).toHaveBeenCalledWith(false)
    await act(async () => { await view.current.handleSteamIdentityChange('wallpaper-engine') })
    expect(fake.api.config.setSteamIdentity).toHaveBeenCalledWith('wallpaper-engine')
    expect(view.current.steamIdentitySaved).toBe(true)
    await waitFor(() => { expect(view.current.steamIdentity).toBe('wallpaper-engine') })
  })

  it('keeps unsaved text when another setting is saved, and drops it when the saved text changes elsewhere', async () => {
    const view = await open(useLibrarySettings)
    act(() => { view.current.workshopFolder.edit('/typing') })
    await save(() => view.current.backupFolder, '/b')
    expect(view.current.workshopFolder.text).toBe('/typing')
    act(() => { patchConfig(view.client, { workshopPath: '/elsewhere' }) })
    await waitFor(() => { expect(view.current.workshopFolder.text).toBe('/elsewhere') })
    act(() => { patchConfig(view.client, { workshopPath: null }) })
    await waitFor(() => { expect(view.current.workshopFolder.text).toBe('/default') })
  })

  it('loads a backup folder once it is saved, and shows what the scan found', async () => {
    let done!: (result: unknown) => void
    installConfig({}, { backup: { scan: () => new Promise((resolve) => { done = resolve }) } })
    const view = await open(useLibrarySettings)
    fake.api.config.setBackupPath.mockRejectedValueOnce(new Error('missing'))
    await save(() => view.current.backupFolder, '/nope')
    expect(fake.api.backup.scan).not.toHaveBeenCalled()

    await save(() => view.current.backupFolder, '/b')
    expect(view.current).toMatchObject({ backupFolder: { saved: true, text: '/b' }, backupScanning: true, backupScanned: null })
    await save(() => view.current.backupFolder, '/b')
    expect(fake.api.backup.scan).toHaveBeenCalledTimes(1)
    await act(async () => { done({ imported: 300, linked: 1, removed: 0, unlinked: 0, previewsFixed: 0, corrupted: [] }) })
    await waitFor(() => { expect(view.current.backupScanning).toBe(false) })
    expect(view.current.backupScanned).toContain('300')
  })

  it('shows what was saved without a network too', async () => {
    const view = await open(useLibrarySettings)
    act(() => { window.dispatchEvent(new Event('offline')) })
    try {
      await save(() => view.current.workshopFolder, '/w')
      expect(view.current.workshopFolder.text).toBe('/w')
    } finally {
      act(() => { window.dispatchEvent(new Event('online')) })
    }
  })

  it('puts a switch back when saving fails', async () => {
    const view = await open(useLibrarySettings)
    fake.api.config.setAutoUnsubscribeAfterBackup.mockRejectedValueOnce(new Error('disk full'))
    await act(async () => { await view.current.autoUnsubscribe.toggle() })
    await waitFor(() => { expect(view.current.autoUnsubscribe.on).toBe(true) })
    expect(document.body.textContent).toContain('disk full')
  })
})

describe('useSystemSettings', () => {
  beforeEach(() => { installConfig() })

  it('shows the config and flips the tray', async () => {
    const view = await open(useSystemSettings)
    expect(view.current).toMatchObject({ tray: { on: true }, autostartSupported: true, autostartMinimized: true, autostartPlaylistId: 'pl', autostartCompositorLine: 'exec x' })
    await act(async () => { await view.current.tray.toggle() })
    expect(fake.api.config.setTrayEnabled).toHaveBeenCalledWith(false)
    await waitFor(() => { expect(view.current.tray.on).toBe(false) })
  })

  it('puts the autostart back and says why when its entry cannot be written', async () => {
    const view = await open(useSystemSettings)
    fake.api.config.setAutostart.mockRejectedValueOnce(new Error("Error invoking remote method 'config:set-autostart': Error: EACCES: permission denied"))
    await act(async () => { await view.current.saveAutostart({ autostartEnabled: true }) })
    await waitFor(() => { expect(view.current.autostartEnabled).toBe(false) })
    expect(document.body.textContent).toContain('EACCES: permission denied')
    expect(document.body.textContent).not.toContain('Error invoking')
  })

  it('changes one autostart value and keeps the others', async () => {
    const view = await open(useSystemSettings)
    await act(async () => { await view.current.saveAutostart({ autostartEnabled: true }) })
    expect(fake.api.config.setAutostart).toHaveBeenLastCalledWith(true, true, 'pl')
    await act(async () => { await view.current.saveAutostart({ autostartPlaylistId: null }) })
    expect(fake.api.config.setAutostart).toHaveBeenLastCalledWith(true, true, null)
    await act(async () => { await view.current.saveAutostart({ autostartMinimized: false }) })
    expect(fake.api.config.setAutostart).toHaveBeenLastCalledWith(true, false, null)
  })
})

describe('useFpsSettings', () => {
  beforeEach(() => { installConfig({}, { library: { resetFpsOverrides: { count: 7 } } }) })

  it('saves a number, an empty field as none, and nothing for a bad value', async () => {
    const view = await open(useFpsSettings)
    expect(view.current).toMatchObject({ defaultFps: { text: '30' }, recommendedFps: { on: true }, recommendedWebFps: { on: false } })
    await save(() => view.current.defaultFps, '45')
    expect(fake.api.config.setDefaultFps).toHaveBeenCalledWith(45)
    expect(view.current.defaultFps.saved).toBe(true)
    await save(() => view.current.defaultFps, ' ')
    expect(fake.api.config.setDefaultFps).toHaveBeenLastCalledWith(null)
    expect(view.current.defaultFps.text).toBe('')
    for (const bad of ['0', 'x']) await save(() => view.current.defaultFps, bad)
    expect(fake.api.config.setDefaultFps).toHaveBeenCalledTimes(2)
  })

  it('flips the recommended fps switches', async () => {
    const view = await open(useFpsSettings)
    await act(async () => { await view.current.recommendedFps.toggle(); await view.current.recommendedWebFps.toggle() })
    expect(fake.api.config.setRecommendedFpsEnabled).toHaveBeenCalledWith(false)
    expect(fake.api.config.setRecommendedWebFpsEnabled).toHaveBeenCalledWith(true)
  })

  it('keeps a saved field and a switch flipped while the config was being read', async () => {
    const view = await open(useFpsSettings)
    const before = await window.electronAPI.config.get()
    let answer!: () => void
    fake.api.config.get.mockImplementationOnce(() => new Promise((resolve) => { answer = () => { resolve({ ...before, defaultFps: 60 }) } }))
    act(() => { view.current.defaultFps.edit('60') })
    let saved!: Promise<void>
    act(() => { saved = view.current.defaultFps.submit() })
    await waitFor(() => { expect(answer).toBeTruthy() })
    fake.api.config.setRecommendedFpsEnabled.mockImplementationOnce(() => new Promise(() => {}))
    act(() => { void view.current.recommendedFps.toggle() })
    await act(async () => { answer(); await saved })
    await waitFor(() => { expect(view.current).toMatchObject({ defaultFps: { text: '60' }, recommendedFps: { on: false } }) })
  })

  it('asks before resetting the overrides, then says how many it reset', async () => {
    const view = await open(useFpsSettings)
    view.client.setQueryData(['library', 'item', '1'], { fpsOverride: 144 })
    await act(async () => { await view.current.handleResetFpsOverrides() })
    expect(view.current.resetFpsConfirm).toBe(true)
    expect(fake.api.library.resetFpsOverrides).not.toHaveBeenCalled()
    await act(async () => { await view.current.handleResetFpsOverrides() })
    expect(view.current.resetFpsConfirm).toBe(false)
    expect(view.current.resetFpsMsg).toContain('7')
    expect(view.client.getQueryState(['library', 'item', '1'])?.isInvalidated).toBe(true)
  })
})

describe('useDesktopIconsSettings', () => {
  beforeEach(() => {
    fake = installElectronApi({ desktopIcons: { getEnabled: false, getAuto: true, getAfterQuit: true, getStatus: { available: true }, installDeps: { ok: true } } })
  })

  it('loads the state', async () => {
    const { result } = renderHook(() => useDesktopIconsSettings())
    await waitFor(() => { expect(result.current.desktopIconsStatus).toEqual({ available: true }) })
    expect(result.current.enabled.on).toBe(false)
    expect(result.current.auto.on).toBe(true)
  })

  it('turns the overlay on and checks the status right away and again later', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    const { result } = renderHook(() => useDesktopIconsSettings())
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    await act(async () => { await result.current.enabled.toggle() })
    expect(fake.api.desktopIcons.setEnabled).toHaveBeenCalledWith(true)
    const calls = fake.api.desktopIcons.getStatus.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(3100) })
    expect(fake.api.desktopIcons.getStatus.mock.calls.length).toBe(calls + 1)
    expect(result.current.enabled.on).toBe(true)
  })

  it.each([
    ['enabled', 'getEnabled', false],
    ['auto', 'getAuto', true],
    ['afterQuit', 'getAfterQuit', true]
  ] as const)('keeps a click on %s that came before the saved value', async (name, getter, saved) => {
    let answer!: (value: boolean) => void
    fake.api.desktopIcons[getter].mockReturnValueOnce(new Promise<boolean>((resolve) => { answer = resolve }))
    const { result } = renderHook(() => useDesktopIconsSettings())
    await act(async () => { await result.current[name].toggle() })
    await act(async () => { answer(saved) })
    expect(result.current[name].on).toBe(!saved)
  })

  it('installs the dependencies and shows a failure', async () => {
    const { result } = renderHook(() => useDesktopIconsSettings())
    await act(async () => { await result.current.handleDesktopIconsInstall() })
    expect(result.current.desktopIconsInstall).toEqual({ busy: false, error: undefined })
    fake.api.desktopIcons.installDeps.mockResolvedValueOnce({ ok: false, error: 'no pip' })
    await act(async () => { await result.current.handleDesktopIconsInstall() })
    expect(result.current.desktopIconsInstall).toEqual({ busy: false, error: 'no pip' })
    fake.api.desktopIcons.installDeps.mockRejectedValueOnce(new Error('no answer'))
    await act(async () => { await result.current.handleDesktopIconsInstall() })
    expect(result.current.desktopIconsInstall).toEqual({ busy: false, error: 'no answer' })
  })

  it('flips the automatic mode', async () => {
    const { result } = renderHook(() => useDesktopIconsSettings())
    await act(async () => { await result.current.auto.toggle() })
    expect(fake.api.desktopIcons.setAuto).toHaveBeenCalledWith(false)
  })

  it('flips keeping the icons after quitting', async () => {
    const { result } = renderHook(() => useDesktopIconsSettings())
    await waitFor(() => { expect(result.current.afterQuit.on).toBe(true) })
    await act(async () => { await result.current.afterQuit.toggle() })
    expect(fake.api.desktopIcons.setAfterQuit).toHaveBeenCalledWith(false)
  })
})
