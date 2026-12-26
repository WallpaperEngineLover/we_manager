// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installElectronApi, type FakeElectronApi } from '../../test-utils/electronApi'
import { useDesktopIconsSettings } from './useDesktopIconsSettings'
import { useDisplaySettings } from './useDisplaySettings'
import { useFpsSettings } from './useFpsSettings'
import { useLibrarySettings } from './useLibrarySettings'
import { useSystemSettings } from './useSystemSettings'

let fake: FakeElectronApi

beforeEach(() => { fake = installElectronApi() })
afterEach(() => { vi.useRealTimers() })

const cfg = (extra: Record<string, unknown> = {}) => ({
  audioScreen: 'DP-1', ambientVolume: 40, defaultAudioSensitivity: 1.5, workshopPath: null, defaultWorkshopPath: '/default', backupPath: null,
  autoUnsubscribeAfterBackup: true, steamIdentity: 'standalone', trayEnabled: true, autostartSupported: true, autostartCompositorLine: 'exec x',
  autostartEnabled: false, autostartMinimized: true, autostartPlaylistId: 'pl', defaultFps: 30, recommendedFpsEnabled: true, recommendedWebFpsEnabled: false, ...extra
}) as never

describe('useDisplaySettings', () => {
  beforeEach(() => { fake = installElectronApi({ lwe: { listScreens: ['DP-1', 'HDMI-1'] } }) })

  it('lists the screens and takes over the config', async () => {
    const { result } = renderHook(() => useDisplaySettings())
    await waitFor(() => { expect(result.current.screens).toEqual(['DP-1', 'HDMI-1']) })
    act(() => { result.current.applyConfig(cfg()) })
    expect(result.current).toMatchObject({ audioScreen: 'DP-1', ambientVolume: { text: '40' }, audioSensitivity: { text: '150' } })
    act(() => { result.current.applyConfig(cfg({ ambientVolume: null })) })
    expect(result.current.ambientVolume.text).toBe('')
  })

  it('stores the audio screen and tells the running engines', async () => {
    const { result } = renderHook(() => useDisplaySettings())
    await act(async () => { await result.current.handleAudioScreenChange('HDMI-1') })
    expect(fake.api.config.setAudioScreen).toHaveBeenCalledWith('HDMI-1')
    expect(fake.api.lwe.hotswapSettings).toHaveBeenCalledWith({ audioScreen: 'HDMI-1' })
    await act(async () => { await result.current.handleAudioScreenChange(null) })
    expect(fake.api.lwe.hotswapSettings).toHaveBeenLastCalledWith({ audioScreen: '' })
  })

  it('refreshes the screens', async () => {
    const { result } = renderHook(() => useDisplaySettings())
    fake.api.lwe.listScreens.mockResolvedValue(['DP-2'])
    await act(async () => { await result.current.handleRefreshScreens() })
    expect(result.current.screens).toEqual(['DP-2'])
    expect(result.current.screensRefreshing).toBe(false)
  })

  it('saves a valid ambient volume, an empty one as none, and rejects the rest', async () => {
    const { result } = renderHook(() => useDisplaySettings())
    act(() => { result.current.ambientVolume.edit('64') })
    await act(async () => { await result.current.ambientVolume.submit() })
    expect(fake.api.config.setAmbientVolume).toHaveBeenCalledWith(64)
    expect(fake.api.lwe.hotswapSettings).toHaveBeenCalledWith({ ambientVolume: 64 })
    expect(result.current.ambientVolume.saved).toBe(true)
    act(() => { result.current.ambientVolume.edit('') })
    await act(async () => { await result.current.ambientVolume.submit() })
    expect(fake.api.config.setAmbientVolume).toHaveBeenLastCalledWith(null)
    expect(fake.api.lwe.hotswapSettings).toHaveBeenCalledTimes(1)
    for (const bad of ['129', '-1', 'abc']) {
      act(() => { result.current.ambientVolume.edit(bad) })
      await act(async () => { await result.current.ambientVolume.submit() })
    }
    expect(fake.api.config.setAmbientVolume).toHaveBeenCalledTimes(2)
  })

  it('saves the audio sensitivity as a multiplier and hotswaps it for all', async () => {
    const { result } = renderHook(() => useDisplaySettings())
    act(() => { result.current.audioSensitivity.edit('150') })
    await act(async () => { await result.current.audioSensitivity.submit() })
    expect(fake.api.config.setDefaultAudioSensitivity).toHaveBeenCalledWith(1.5)
    expect(fake.api.lwe.hotswapSettings).toHaveBeenCalledWith({ audioSensitivity: { '*': 1.5 } })
    act(() => { result.current.audioSensitivity.edit('201') })
    await act(async () => { await result.current.audioSensitivity.submit() })
    expect(fake.api.config.setDefaultAudioSensitivity).toHaveBeenCalledTimes(1)
  })

  it('forgets the "saved" mark after two seconds', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    const { result } = renderHook(() => useDisplaySettings())
    act(() => { result.current.ambientVolume.edit('5') })
    await act(async () => { await result.current.ambientVolume.submit() })
    expect(result.current.ambientVolume.saved).toBe(true)
    await act(async () => { await vi.advanceTimersByTimeAsync(2100) })
    expect(result.current.ambientVolume.saved).toBe(false)
  })
})

describe('useLibrarySettings', () => {
  it('shows the default workshop folder until one is saved', () => {
    const { result } = renderHook(() => useLibrarySettings())
    act(() => { result.current.applyConfig(cfg()) })
    expect(result.current).toMatchObject({ workshopFolder: { text: '/default' }, backupFolder: { text: '' }, autoUnsubscribe: { on: true }, steamIdentity: 'standalone' })
    act(() => { result.current.applyConfig(cfg({ workshopPath: '/mine', backupPath: '/b' })) })
    expect(result.current).toMatchObject({ workshopFolder: { text: '/mine' }, backupFolder: { text: '/b' } })
  })

  it('browses for the folders and keeps the old one when cancelled', async () => {
    fake = installElectronApi({ config: { pickFolder: '/picked' } })
    const { result } = renderHook(() => useLibrarySettings())
    await act(async () => { await result.current.workshopFolder.browse() })
    expect(result.current.workshopFolder.text).toBe('/picked')
    fake.api.config.pickFolder.mockResolvedValueOnce(null)
    await act(async () => { await result.current.backupFolder.browse() })
    expect(result.current.backupFolder.text).toBe('')
    fake.api.config.pickFolder.mockResolvedValueOnce('/bk')
    await act(async () => { await result.current.backupFolder.browse() })
    expect(result.current.backupFolder.text).toBe('/bk')
  })

  it('saves the paths and the identity, and flips the auto unsubscribe', async () => {
    const { result } = renderHook(() => useLibrarySettings())
    act(() => { result.current.workshopFolder.edit('/w'); result.current.backupFolder.edit('/b') })
    await act(async () => { await result.current.workshopFolder.submit(); await result.current.backupFolder.submit() })
    expect(fake.api.config.setWorkshopPath).toHaveBeenCalledWith('/w')
    expect(fake.api.config.setBackupPath).toHaveBeenCalledWith('/b')
    expect(result.current.workshopFolder.saved && result.current.backupFolder.saved).toBe(true)
    await act(async () => { await result.current.autoUnsubscribe.toggle() })
    expect(fake.api.config.setAutoUnsubscribeAfterBackup).toHaveBeenCalledWith(true)
    await act(async () => { await result.current.handleSteamIdentityChange('standalone') })
    expect(fake.api.config.setSteamIdentity).toHaveBeenCalledWith('standalone')
    expect(result.current.steamIdentitySaved).toBe(true)
  })
})

describe('useSystemSettings', () => {
  it('takes over the config', () => {
    const { result } = renderHook(() => useSystemSettings())
    act(() => { result.current.applyConfig(cfg()) })
    expect(result.current).toMatchObject({ tray: { on: true }, autostartSupported: true, autostartMinimized: true, autostartPlaylistId: 'pl', autostartCompositorLine: 'exec x' })
  })

  it('flips the tray', async () => {
    const { result } = renderHook(() => useSystemSettings())
    await act(async () => { await result.current.tray.toggle() })
    expect(fake.api.config.setTrayEnabled).toHaveBeenCalledWith(true)
    expect(result.current.tray.on).toBe(true)
  })

  it('changes one autostart value and keeps the others', async () => {
    const { result } = renderHook(() => useSystemSettings())
    act(() => { result.current.applyConfig(cfg()) })
    await act(async () => { await result.current.saveAutostart({ enabled: true }) })
    expect(fake.api.config.setAutostart).toHaveBeenLastCalledWith(true, true, 'pl')
    await act(async () => { await result.current.saveAutostart({ playlistId: null }) })
    expect(fake.api.config.setAutostart).toHaveBeenLastCalledWith(true, true, null)
    await act(async () => { await result.current.saveAutostart({ minimized: false }) })
    expect(fake.api.config.setAutostart).toHaveBeenLastCalledWith(true, false, null)
  })
})

describe('useFpsSettings', () => {
  it('takes over the config', () => {
    const { result } = renderHook(() => useFpsSettings())
    act(() => { result.current.applyConfig(cfg()) })
    expect(result.current).toMatchObject({ defaultFps: { text: '30' }, recommendedFps: { on: true }, recommendedWebFps: { on: false } })
    act(() => { result.current.applyConfig(cfg({ defaultFps: null })) })
    expect(result.current.defaultFps.text).toBe('')
  })

  it('saves a number, an empty field as none, and nothing for a bad value', async () => {
    const { result } = renderHook(() => useFpsSettings())
    act(() => { result.current.defaultFps.edit('45') })
    await act(async () => { await result.current.defaultFps.submit() })
    expect(fake.api.config.setDefaultFps).toHaveBeenCalledWith(45)
    expect(result.current.defaultFps.saved).toBe(true)
    act(() => { result.current.defaultFps.edit(' ') })
    await act(async () => { await result.current.defaultFps.submit() })
    expect(fake.api.config.setDefaultFps).toHaveBeenLastCalledWith(null)
    for (const bad of ['0', 'x']) {
      act(() => { result.current.defaultFps.edit(bad) })
      await act(async () => { await result.current.defaultFps.submit() })
    }
    expect(fake.api.config.setDefaultFps).toHaveBeenCalledTimes(2)
  })

  it('flips the recommended fps switches', async () => {
    const { result } = renderHook(() => useFpsSettings())
    await act(async () => { await result.current.recommendedFps.toggle(); await result.current.recommendedWebFps.toggle() })
    expect(fake.api.config.setRecommendedFpsEnabled).toHaveBeenCalledWith(true)
    expect(fake.api.config.setRecommendedWebFpsEnabled).toHaveBeenCalledWith(false)
  })

  it('asks before resetting the overrides, then says how many it reset', async () => {
    fake = installElectronApi({ library: { resetFpsOverrides: { count: 7 } } })
    const { result } = renderHook(() => useFpsSettings())
    await act(async () => { await result.current.handleResetFpsOverrides() })
    expect(result.current.resetFpsConfirm).toBe(true)
    expect(fake.api.library.resetFpsOverrides).not.toHaveBeenCalled()
    await act(async () => { await result.current.handleResetFpsOverrides() })
    expect(result.current.resetFpsConfirm).toBe(false)
    expect(result.current.resetFpsMsg).toContain('7')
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
