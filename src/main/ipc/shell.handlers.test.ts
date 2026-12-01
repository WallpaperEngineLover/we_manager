import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { IpcChannels } from '@shared/ipc-channels'

const handlers = new Map<string, (...args: unknown[]) => Promise<{ ok: boolean; error?: string }>>()
const openPath = vi.fn<(p: string) => Promise<string>>(async () => '')
const openExternal = vi.fn<(u: string) => Promise<void>>(async () => {})

vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, fn: never) => handlers.set(channel, fn) },
  shell: { openPath: (p: string) => openPath(p), openExternal: (u: string) => openExternal(u), showItemInFolder: vi.fn<(p: string) => void>() }
}))

vi.mock('../utils/platform', () => ({ isCommandAvailable: () => false }))

const { registerShellHandlers } = await import('./shell.handlers')

function call(channel: string, ...args: unknown[]) {
  return handlers.get(channel)!({}, ...args)
}

describe('shell handlers', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wem-shell-'))

  beforeEach(() => {
    handlers.clear()
    openPath.mockClear()
    openExternal.mockClear()
    registerShellHandlers()
  })

  it('opens an existing folder', async () => {
    expect(await call(IpcChannels.SHELL_OPEN_PATH, dir)).toEqual({ ok: true, error: undefined })
    expect(openPath).toHaveBeenCalledWith(dir)
  })

  it('does not hand a missing path or a non-string to the opener', async () => {
    expect((await call(IpcChannels.SHELL_OPEN_PATH, path.join(dir, 'nope'))).ok).toBe(false)
    expect((await call(IpcChannels.SHELL_OPEN_PATH, '')).ok).toBe(false)
    expect((await call(IpcChannels.SHELL_OPEN_PATH, { toString: () => dir })).ok).toBe(false)
    expect(openPath).not.toHaveBeenCalled()
  })

  it('opens only safe links', async () => {
    expect((await call(IpcChannels.SHELL_OPEN_EXTERNAL, 'file:///etc/passwd')).ok).toBe(false)
    expect((await call(IpcChannels.SHELL_OPEN_EXTERNAL, 'https://example.org')).ok).toBe(true)
    expect(openExternal).toHaveBeenCalledTimes(1)
  })
})

describe('opening files and folders', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sh-'))
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'sh2-'))

  beforeEach(() => { openPath.mockClear(); openPath.mockResolvedValue('') })

  it('opens a file with the default program and reports a missing one', async () => {
    await expect(call(IpcChannels.SHELL_OPEN_WITH_DEFAULT, dir)).resolves.toEqual({ ok: true, error: undefined })
    await expect(call(IpcChannels.SHELL_OPEN_WITH_DEFAULT, path.join(dir, 'nope'))).resolves.toEqual({ ok: false, error: 'File not found' })
    openPath.mockResolvedValueOnce('no application')
    await expect(call(IpcChannels.SHELL_OPEN_WITH_DEFAULT, dir)).resolves.toEqual({ ok: false, error: 'no application' })
  })

  it('shows a folder in the file manager only when it exists', async () => {
    await expect(Promise.resolve(call(IpcChannels.SHELL_OPEN_IN_FILE_MANAGER, dir))).resolves.toEqual({ ok: true })
    await expect(Promise.resolve(call(IpcChannels.SHELL_OPEN_IN_FILE_MANAGER, path.join(dir, 'nope')))).resolves.toEqual({ ok: false, error: 'Path not found' })
  })

  it('opens one path directly, and says so when none exist', async () => {
    await expect(call(IpcChannels.SHELL_OPEN_PATHS, [dir, dir, path.join(dir, 'nope')])).resolves.toEqual({ ok: true, error: undefined })
    expect(openPath).toHaveBeenCalledTimes(1)
    await expect(call(IpcChannels.SHELL_OPEN_PATHS, [path.join(dir, 'nope')])).resolves.toEqual({ ok: false, error: 'No valid paths' })
  })

  it('opens several paths one after another without a tabbed file manager', async () => {
    await expect(call(IpcChannels.SHELL_OPEN_PATHS, [dir, other])).resolves.toEqual({ ok: true })
    expect(openPath).toHaveBeenCalledTimes(2)
  })
})
