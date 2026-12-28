import * as os from 'os'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { app, unref, spawn, runningAppImage } = vi.hoisted(() => {
  const unref = vi.fn<() => void>()
  const on = vi.fn<(event: string, cb: (err: Error) => void) => void>()
  return {
    app: {
      relaunch: vi.fn<(options: { args: string[] }) => void>(),
      quit: vi.fn<() => void>(),
      exit: vi.fn<(code: number) => void>(),
      releaseSingleInstanceLock: vi.fn<() => void>()
    },
    unref,
    spawn: vi.fn<(cmd: string, args: string[], opts: object) => { unref: () => void; on: typeof on }>(() => ({ unref, on })),
    runningAppImage: vi.fn<() => string | undefined>()
  }
})

vi.mock('electron', () => ({ app }))
vi.mock('child_process', () => ({ spawn, execFile: () => undefined }))
vi.mock('./platform', async (importOriginal) => ({ ...(await importOriginal<typeof import('./platform')>()), runningAppImage }))

import { relaunchApp } from './relaunch'

beforeEach(() => {
  app.relaunch.mockReset()
  app.quit.mockReset()
  app.exit.mockReset()
  spawn.mockClear()
  unref.mockClear()
  runningAppImage.mockReset()
})

describe('relaunchApp', () => {
  it("lets Electron relaunch with the given arguments and quits outside an AppImage", () => {
    runningAppImage.mockReturnValue(undefined)
    relaunchApp(['--hidden'])
    expect(app.relaunch).toHaveBeenCalledWith({ args: ['--hidden'] })
    expect(app.quit).toHaveBeenCalledTimes(1)
    expect(app.exit).not.toHaveBeenCalled()
    expect(spawn).not.toHaveBeenCalled()
  })

  it('exits instead of quitting when asked to', () => {
    runningAppImage.mockReturnValue(undefined)
    relaunchApp([], 'exit')
    expect(app.exit).toHaveBeenCalledWith(0)
    expect(app.quit).not.toHaveBeenCalled()
  })

  it('starts an AppImage itself, detached, in the folder it was started from', () => {
    runningAppImage.mockReturnValue('/home/u/WE.AppImage')
    vi.stubEnv('OWD', os.tmpdir())
    vi.stubEnv('APPDIR', '/tmp/.mount_a')
    relaunchApp(['--minimized'])
    expect(app.relaunch).not.toHaveBeenCalled()
    expect(spawn).toHaveBeenCalledTimes(1)
    const [cmd, args, opts] = spawn.mock.calls[0] as unknown as [string, string[], { detached: boolean; stdio: string; cwd: string; env: NodeJS.ProcessEnv }]
    expect(cmd).toBe('bash')
    expect(args.slice(0, 2)).toEqual(['--norc', '-c'])
    expect(args.slice(3)).toEqual(['/home/u/WE.AppImage', '--minimized'])
    expect(opts).toMatchObject({ detached: true, stdio: 'ignore', cwd: os.tmpdir() })
    expect(opts.env.APPDIR).toBeUndefined()
    expect(opts.env.OWD).toBeUndefined()
    expect(unref).toHaveBeenCalledTimes(1)
    expect(app.releaseSingleInstanceLock.mock.invocationCallOrder[0]).toBeLessThan(spawn.mock.invocationCallOrder[0])
    expect(app.quit).toHaveBeenCalledTimes(1)
    vi.unstubAllEnvs()
  })

  it.each(['', '/gone/since'])('falls back to the home folder without the folder it was started in (%s)', (owd) => {
    runningAppImage.mockReturnValue('/home/u/WE.AppImage')
    vi.stubEnv('OWD', owd)
    relaunchApp([])
    expect((spawn.mock.calls[0] as unknown as [string, string[], { cwd: string }])[2].cwd).toBe(os.homedir())
    vi.unstubAllEnvs()
  })

  it('closes inherited descriptors before it execs the AppImage', () => {
    runningAppImage.mockReturnValue('/home/u/WE.AppImage')
    relaunchApp([])
    const script = (spawn.mock.calls[0] as unknown as [string, string[]])[1][2]
    expect(script).toContain('/proc/$$/fd/*')
    expect(script).toContain('[ "$fd" -gt 2 ]')
    expect(script).toContain('exec "$0" "$@"')
  })
})
