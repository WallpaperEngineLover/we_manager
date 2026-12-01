import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  flatpak: false,
  exec: vi.fn<(file: string, args: string[], opts: unknown) => Promise<{ stdout: string }>>(),
  files: new Map<string, string>(),
  links: new Map<string, string>(),
  procs: [] as string[]
}))

vi.mock('./flatpak', () => ({ hostCommand: (c: string, a: string[]) => [c, a], isFlatpak: () => m.flatpak }))
vi.mock('./exec', () => ({ execFileAsync: m.exec }))
vi.mock('fs/promises', () => ({
  readdir: async () => { if (m.procs.length === 0 && m.files.has('__fail')) throw new Error('no proc'); return m.procs },
  readFile: async (p: string) => { const v = m.files.get(p); if (v === undefined) throw new Error('ENOENT'); return v },
  readlink: async (p: string) => { const v = m.links.get(p); if (v === undefined) throw new Error('ENOENT'); return v }
}))

const proc = await import('./processes')

beforeEach(() => {
  vi.clearAllMocks()
  m.flatpak = false
  m.files.clear()
  m.links.clear()
  m.procs = []
})

describe('processNames', () => {
  it('collects the comm, the program and the exe of a Wine process', () => {
    const names = proc.processNames('game.exe', 'Z:\\games\\Game.EXE\0--fullscreen', '/usr/bin/wine64')
    expect(names).toContain('game')
    expect(names.length).toBeGreaterThanOrEqual(2)
  })

  it('ignores empty names', () => {
    expect(proc.processNames('', '', '')).toEqual([])
  })
})

describe('listProcessNames', () => {
  it('reads /proc and remembers a process until its name changes', async () => {
    m.procs = ['101', 'self', '102']
    m.files.set('/proc/101/comm', 'firefox\n')
    m.files.set('/proc/101/cmdline', '/usr/lib/firefox/firefox\0-new-tab')
    m.files.set('/proc/102/comm', 'steam\n')
    m.links.set('/proc/102/exe', '/usr/bin/steam')
    const names = await proc.listProcessNames()
    expect(names).toContain('firefox')
    expect(names).toContain('steam')
    m.files.set('/proc/101/cmdline', 'changed')
    expect(await proc.listProcessNames()).toContain('firefox')
    m.procs = ['102']
    expect([...(await proc.listProcessNames())]).not.toContain('firefox')
  })

  it('is empty when /proc cannot be listed', async () => {
    m.files.set('__fail', '1')
    expect((await proc.listProcessNames()).size).toBe(0)
  })

  it('asks ps on the host inside a Flatpak', async () => {
    m.flatpak = true
    m.exec.mockResolvedValue({ stdout: 'firefox        /usr/lib/firefox/firefox -new-tab\nsteam          steam -silent\n\n' })
    const names = await proc.listProcessNames()
    expect(names).toContain('firefox')
    expect(names).toContain('steam')
    m.exec.mockRejectedValue(new Error('x'))
    expect((await proc.listProcessNames()).size).toBe(0)
  })
})

describe('parents', () => {
  it('snapshots all parents from one ps call', async () => {
    m.exec.mockResolvedValue({ stdout: '  10 1\n 20 10\nbad line\n' })
    const snapshot = await proc.parentSnapshot()
    expect(snapshot.get(20)).toBe(10)
    expect(snapshot.get(10)).toBe(1)
    m.exec.mockRejectedValue(new Error('x'))
    expect((await proc.parentSnapshot()).size).toBe(0)
  })

  it('reads the parent from /proc, even with parentheses in the name', async () => {
    m.files.set('/proc/7/stat', '7 (my (odd) name) S 42 7 7 0')
    await expect(proc.parentPid(7)).resolves.toBe(42)
    await expect(proc.parentPid(8)).resolves.toBe(0)
  })

  it('asks ps in a Flatpak', async () => {
    m.flatpak = true
    m.exec.mockResolvedValueOnce({ stdout: ' 99\n' })
    await expect(proc.parentPid(5)).resolves.toBe(99)
    m.exec.mockRejectedValueOnce(new Error('x'))
    await expect(proc.parentPid(5)).resolves.toBe(0)
  })
})
