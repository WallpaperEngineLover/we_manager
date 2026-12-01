// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { installElectronApi, type FakeElectronApi } from '../test-utils/electronApi'
import { renderHookWithProviders } from '../test-utils/render'
import { useConfig, useConfigSection, useFolders, useLweInstallProgress, useLweInstalled, usePlaybackStates, useWallpaperPicker } from './queries'

let fake: FakeElectronApi

// lets the first fetch of a query finish, so it cannot overwrite what a test sets afterwards
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)) })

describe('useConfig and useConfigSection', () => {
  beforeEach(() => {
    fake = installElectronApi({ config: { get: { defaultFps: 30, ambientVolume: 10 } } })
  })

  it('loads the config', async () => {
    const { result } = renderHookWithProviders(() => useConfig())
    await waitFor(() => { expect(result.current).toMatchObject({ defaultFps: 30 }) })
  })

  it('shows the edit right away, saves it and reloads the config', async () => {
    const saved: unknown[] = []
    const { result, client } = renderHookWithProviders(() =>
      useConfigSection((c) => ({ fps: c.defaultFps }), (section) => { saved.push(section) })
    )
    await waitFor(() => { expect(result.current[0]).toEqual({ fps: 30 }) })
    act(() => { result.current[1]({ fps: 60 }) })
    expect(result.current[0]).toEqual({ fps: 60 })
    expect(saved).toEqual([{ fps: 60 }])
    await waitFor(() => { expect(fake.api.config.get).toHaveBeenCalledTimes(2) })
    expect(client.getQueryState(['config'])).toBeTruthy()
  })

  it('drops the edit when saving fails', async () => {
    const { result } = renderHookWithProviders(() =>
      useConfigSection((c) => ({ fps: c.defaultFps }), () => Promise.reject(new Error('no')))
    )
    await waitFor(() => { expect(result.current[0]).toEqual({ fps: 30 }) })
    act(() => { result.current[1]({ fps: 60 }) })
    await waitFor(() => { expect(result.current[0]).toEqual({ fps: 30 }) })
  })

  it('has no section and ignores changes before the config arrived', () => {
    installElectronApi({ config: { get: () => new Promise(() => undefined) } })
    const { result } = renderHookWithProviders(() => useConfigSection((c) => ({ fps: c.defaultFps }), () => undefined))
    expect(result.current[0]).toBeNull()
    act(() => { result.current[1]({ fps: 1 }) })
    expect(result.current[0]).toBeNull()
  })
})

describe('useLweInstallProgress', () => {
  beforeEach(() => { installElectronApi() })

  it('shows progress and turns a failed install into an error', async () => {
    const { result } = renderHookWithProviders(() => useLweInstallProgress())
    expect(result.current.progress).toBeNull()
    await settle()
    await act(async () => {
      await result.current.run({ stage: 'downloading', message: 'go', percentage: 1 }, () => Promise.reject(new Error('disk full')), 'lwe.installFailed')
    })
    await waitFor(() => { expect(result.current.progress).toMatchObject({ stage: 'error', percentage: 0 }) })
    expect(result.current.progress?.message).toContain('disk full')
  })

  it('keeps the start progress while the install runs and after it succeeds', async () => {
    const { result } = renderHookWithProviders(() => useLweInstallProgress())
    await settle()
    await act(async () => {
      await result.current.run({ stage: 'downloading', message: 'go', percentage: 1 }, () => Promise.resolve(), 'lwe.installFailed')
    })
    await waitFor(() => { expect(result.current.progress?.message).toBe('go') })
  })
})

describe('simple queries', () => {
  it('knows whether the engine is installed', async () => {
    installElectronApi({ lwe: { status: { installed: true } } })
    const { result } = renderHookWithProviders(() => useLweInstalled())
    expect(result.current).toBe(false)
    await waitFor(() => { expect(result.current).toBe(true) })
  })

  it('follows the playback state pushed by the main process', async () => {
    fake = installElectronApi({ playlist: { getState: [] } })
    const { result } = renderHookWithProviders(() => usePlaybackStates())
    await waitFor(() => { expect(fake.api.on.playlistStateChanged).toHaveBeenCalled() })
    await settle()
    act(() => { fake.emit('playlistStateChanged', [{ screen: 'A' }]) })
    await waitFor(() => { expect(result.current).toEqual([{ screen: 'A' }]) })
  })

  it('filters the picker by title and the caller\'s rule', async () => {
    installElectronApi({ library: { getAll: [{ id: '1', title: 'Cat' }, { id: '2', title: 'Dog' }, { id: '3', title: 'Catfish' }] } })
    const keep = (w: { id: string }) => w.id !== '3'
    const { result, rerender } = renderHookWithProviders(({ q }: { q: string }) => useWallpaperPicker(q, keep as never), { initialProps: { q: '' } })
    await waitFor(() => { expect(result.current.matches).toHaveLength(2) })
    rerender({ q: ' cat ' })
    expect(result.current.matches.map((w) => w.id)).toEqual(['1'])
  })
})

describe('useFolders', () => {
  const folders = [
    { id: 'f1', title: 'One', items: ['1', '2'] },
    { id: 'f2', title: 'Two', items: ['3'] }
  ]

  beforeEach(() => {
    fake = installElectronApi({ folders: { getAll: folders } })
  })

  it('maps items to folders and offers the folders the selection is not fully in', async () => {
    const { result } = renderHookWithProviders(() => useFolders())
    await waitFor(() => { expect(result.current.foldersLoaded).toBe(true) })
    expect(result.current.folderOfItem.get('3')).toBe('f2')
    expect(result.current.menuState(['1', '2'])).toMatchObject({ hasFolder: true })
    expect(result.current.menuState(['1', '2']).moveTargets.map((t) => t.id)).toEqual(['f2'])
    expect(result.current.menuState(['1', '3']).moveTargets.map((t) => t.id)).toEqual(['f1', 'f2'])
    expect(result.current.menuState(['9']).hasFolder).toBe(false)
  })

  it('moves items into a folder and reloads', async () => {
    const { result } = renderHookWithProviders(() => useFolders())
    await waitFor(() => { expect(result.current.foldersLoaded).toBe(true) })
    await act(async () => { await result.current.moveToFolder('f2', ['1']) })
    expect(fake.api.folders.addItems).toHaveBeenCalledWith('f2', ['1'])
    await act(async () => { await result.current.moveToFolder('f2', []) })
    expect(fake.api.folders.addItems).toHaveBeenCalledTimes(1)
  })

  it('removes items only from the folders that hold them', async () => {
    const { result } = renderHookWithProviders(() => useFolders())
    await waitFor(() => { expect(result.current.foldersLoaded).toBe(true) })
    await act(async () => { await result.current.removeFromFolders(['2', '3', '9']) })
    expect(fake.api.folders.removeItems).toHaveBeenCalledWith('f1', ['2'])
    expect(fake.api.folders.removeItems).toHaveBeenCalledWith('f2', ['3'])
  })
})
