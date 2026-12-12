// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installElectronApi, type FakeElectronApi } from '../../test-utils/electronApi'
import { renderHookWithProviders } from '../../test-utils/render'
import { useLweSettings } from './useLweSettings'

let fake: FakeElectronApi

const config = {
  lweRepoUrl: 'https://repo', lweRepoBranch: 'dev', lweCmakeArgs: '-DX=1', defaultLweRepoUrl: 'https://default',
  killLweOnQuit: true, skipPlaylistResume: false, pauseWallpaperWithPlaylist: false, freshProcessOnPathChange: true, stopPlaylistsOnKillAll: false, forgetOnKillAll: true
} as never

beforeEach(() => {
  fake = installElectronApi({
    lwe: { status: { installed: false }, detectDistro: 'fedora', prebuiltTarget: { supported: true, asset: 'x' }, libnodeNeeded: false, killAll: { message: 'killed 2' }, uninstall: { message: 'removed' } },
    editor: { status: { installed: true }, launch: { ok: true } }
  })
})
afterEach(() => { vi.unstubAllGlobals() })

async function setup() {
  const view = renderHookWithProviders(() => useLweSettings())
  await waitFor(() => { expect(view.result.current.distro).toBe('fedora') })
  await waitFor(() => { expect(view.result.current.prebuiltTarget).not.toBeNull() })
  return view
}

describe('useLweSettings', () => {
  it('loads the status of the engine, the editor and the system', async () => {
    const { result } = await setup()
    expect(result.current.lweStatus).toEqual({ installed: false })
    expect(result.current.editorStatus).toEqual({ installed: true })
    expect(result.current.engineManaged).toBe(false)
    expect(result.current.sourceBuildVisible).toBe(false)
  })

  it('takes over the saved config', async () => {
    const { result } = await setup()
    act(() => { result.current.applyConfig(config) })
    expect(result.current).toMatchObject({ lweRepoUrl: 'https://repo', lweRepoBranch: 'dev', lweCmakeArgs: '-DX=1', defaultLweRepo: 'https://default' })
    expect(result.current.killLweOnQuit.on).toBe(true)
    expect(result.current.forgetOnKillAll.on).toBe(true)
    expect(result.current.skipPlaylistResume.on).toBe(false)
  })

  it('shows the source build when there is no prebuilt one, or when asked; never when managed', async () => {
    fake = installElectronApi({ lwe: { status: { installed: false }, detectDistro: 'fedora', prebuiltTarget: { supported: false } }, editor: { status: {} } })
    const none = renderHookWithProviders(() => useLweSettings())
    await waitFor(() => { expect(none.result.current.sourceBuildVisible).toBe(true) })
    fake = installElectronApi({ lwe: { status: { installed: false }, detectDistro: 'fedora', prebuiltTarget: { supported: false, managed: true } }, editor: { status: {} } })
    const managed = renderHookWithProviders(() => useLweSettings())
    await waitFor(() => { expect(managed.result.current.engineManaged).toBe(true) })
    expect(managed.result.current.sourceBuildVisible).toBe(false)
    fake = installElectronApi({ lwe: { status: { installed: false }, detectDistro: 'fedora', prebuiltTarget: { supported: true } }, editor: { status: {} } })
    const { result } = await setup()
    act(() => { result.current.setShowSourceBuild(true) })
    expect(result.current.sourceBuildVisible).toBe(true)
  })

  it('saves the repo settings trimmed, and says it did', async () => {
    const { result } = await setup()
    act(() => { result.current.setLweRepoUrl('  https://mine '); result.current.setLweRepoBranch('  '); result.current.setLweCmakeArgs(' -DY ') })
    await act(async () => { await result.current.handleSaveRepo() })
    expect(fake.api.config.setLweRepo).toHaveBeenCalledWith('https://mine', null)
    expect(fake.api.config.setLweCmakeArgs).toHaveBeenCalledWith('-DY')
    expect(result.current.repoSaved).toBe(true)
  })

  it('saves the repo before building from source', async () => {
    const { result } = await setup()
    act(() => { result.current.setLweRepoUrl('https://mine') })
    await act(async () => { await result.current.handleInstallLwe() })
    expect(fake.api.config.setLweRepo).toHaveBeenCalledWith('https://mine', null)
    expect(fake.api.lwe.install).toHaveBeenCalled()
  })

  it('installs the dependencies, the prebuilt build and libnode', async () => {
    const { result } = await setup()
    await act(async () => { await result.current.handleInstallDeps() })
    await act(async () => { await result.current.handleInstallPrebuilt() })
    await act(async () => { await result.current.handleInstallLibnode() })
    expect(fake.api.lwe.installDeps).toHaveBeenCalled()
    expect(fake.api.lwe.installPrebuilt).toHaveBeenCalled()
    expect(fake.api.lwe.installLibnode).toHaveBeenCalled()
  })

  it('turns a failed install into an error line and is busy while it runs', async () => {
    fake.api.lwe.installPrebuilt.mockRejectedValueOnce(new Error('offline'))
    const { result } = await setup()
    await act(async () => { await result.current.handleInstallPrebuilt() })
    await waitFor(() => { expect(result.current.lweProgress).toMatchObject({ stage: 'error' }) })
    expect(result.current.lweProgress?.message).toContain('offline')
    expect(result.current.isBusy).toBe(false)
    fake.api.lwe.installPrebuilt.mockReturnValueOnce(new Promise(() => undefined))
    act(() => { void result.current.handleInstallPrebuilt() })
    await waitFor(() => { expect(result.current.isBusy).toBe(true) })
    expect(result.current.lweInstalling).toBe(true)
  })

  it('reloads the status once an install has failed', async () => {
    const { result } = await setup()
    const before = fake.api.lwe.status.mock.calls.length
    fake.api.lwe.status.mockResolvedValue({ installed: true })
    fake.api.lwe.installPrebuilt.mockRejectedValueOnce(new Error('x'))
    await act(async () => { await result.current.handleInstallPrebuilt() })
    await waitFor(() => { expect(fake.api.lwe.status.mock.calls.length).toBeGreaterThan(before) })
    await waitFor(() => { expect(result.current.lweStatus).toEqual({ installed: true }) })
  })

  it('uninstalls only after a confirm', async () => {
    vi.stubGlobal('confirm', () => false)
    const { result } = await setup()
    await act(async () => { await result.current.handleUninstallLwe() })
    expect(fake.api.lwe.uninstall).not.toHaveBeenCalled()
    vi.stubGlobal('confirm', () => true)
    await act(async () => { await result.current.handleUninstallLwe() })
    expect(result.current.uninstallMsg).toBe('removed')
    expect(result.current.uninstalling).toBe(false)
    fake.api.lwe.uninstall.mockRejectedValueOnce(new Error('busy'))
    await act(async () => { await result.current.handleUninstallLwe() })
    expect(result.current.uninstallMsg).toContain('busy')
  })

  it('opens the editor and shows why it could not', async () => {
    const { result } = await setup()
    await act(async () => { await result.current.handleOpenEditor() })
    expect(result.current.editorMsg).toBeNull()
    fake.api.editor.launch.mockResolvedValueOnce({ ok: false, message: 'no binary' })
    await act(async () => { await result.current.handleOpenEditor() })
    expect(result.current.editorMsg).toContain('no binary')
  })

  it('stops all engines and shows the answer or the error', async () => {
    const { result } = await setup()
    await act(async () => { await result.current.handleKillAllLwe() })
    expect(result.current.killMsg).toBe('killed 2')
    fake.api.lwe.killAll.mockRejectedValueOnce(new Error('denied'))
    await act(async () => { await result.current.handleKillAllLwe() })
    expect(result.current.killMsg).toContain('denied')
    expect(result.current.killingLwe).toBe(false)
  })

  it.each([
    ['killLweOnQuit', 'setKillLweOnQuit'],
    ['stopPlaylistsOnKillAll', 'setStopPlaylistsOnKillAll'],
    ['forgetOnKillAll', 'setForgetOnKillAll'],
    ['skipPlaylistResume', 'setSkipPlaylistResume'],
    ['pauseWallpaperWithPlaylist', 'setPauseWallpaperWithPlaylist'],
    ['freshProcessOnPathChange', 'setFreshProcessOnPathChange']
  ] as const)('%s flips the setting and saves it', async (setting, save) => {
    const { result } = await setup()
    await act(async () => { await result.current[setting].toggle() })
    expect(result.current[setting].on).toBe(true)
    expect(fake.api.config[save]).toHaveBeenCalledWith(true)
    await act(async () => { await result.current[setting].toggle() })
    expect(fake.api.config[save]).toHaveBeenLastCalledWith(false)
  })
})
