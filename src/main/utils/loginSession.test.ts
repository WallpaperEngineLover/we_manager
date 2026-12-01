import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  files: new Map<string, string>(),
  real: new Map<string, string>(),
  flatpak: false,
  written: [] as { file: string; data: string }[],
  writeFails: false
}))

vi.mock('./flatpak', () => ({ isFlatpak: () => m.flatpak }))
vi.mock('fs', () => ({
  readFileSync: (p: string) => { const v = m.files.get(p); if (v === undefined) throw new Error('ENOENT'); return v },
  realpathSync: (p: string) => { const v = m.real.get(p); if (v === undefined) throw new Error('ENOENT'); return v },
  writeFileSync: (file: string, data: string) => {
    if (m.writeFails) throw new Error('EEXIST')
    m.written.push({ file, data })
    m.files.set(file, data)
  }
}))

const { loginSessionToken } = await import('./loginSession')

const BOOT = '/proc/sys/kernel/random/boot_id'
const MOUNTS = '/proc/self/mountinfo'
const envBefore = { ...process.env }

beforeEach(() => {
  process.env = { ...envBefore, XDG_RUNTIME_DIR: '/run/user/1000' }
  delete process.env.FLATPAK_ID
  delete process.env.XDG_SESSION_ID
  m.files.clear()
  m.real.clear()
  m.flatpak = false
  m.written = []
  m.writeFails = false
  m.files.set(BOOT, 'boot-1\n')
})

describe('loginSessionToken', () => {
  it('uses the id of the mount the runtime dir sits on', () => {
    m.real.set('/run/user/1000', '/run/user/1000')
    m.files.set(MOUNTS, ['20 1 0:5 / / rw - ext4 /dev/sda1 rw', '88 20 0:44 / /run/user/1000 rw - tmpfs tmpfs rw', '90 20 0:45 / /run/user/1001 rw - tmpfs tmpfs rw'].join('\n'))
    expect(loginSessionToken()).toBe('boot-1:m88')
  })

  it('reads mount points with escaped spaces', () => {
    m.real.set('/run/user/1000', '/run/my dir/1000')
    m.files.set(MOUNTS, '77 20 0:44 / /run/my\\040dir rw - tmpfs tmpfs rw')
    expect(loginSessionToken()).toBe('boot-1:m77')
  })

  it('falls back to the session id when the mount cannot be found', () => {
    process.env.XDG_SESSION_ID = '4'
    expect(loginSessionToken()).toBe('boot-1:4')
    m.real.set('/run/user/1000', '/run/user/1000')
    expect(loginSessionToken()).toBe('boot-1:4')
    delete process.env.XDG_SESSION_ID
    expect(loginSessionToken()).toBe('boot-1:')
  })

  it('uses a relative or missing runtime dir as the default location', () => {
    process.env.XDG_RUNTIME_DIR = 'relative'
    m.real.set(`/run/user/${process.getuid?.() ?? 0}`, '/x')
    m.files.set(MOUNTS, '5 1 0:1 / / rw - ext4 a rw')
    expect(loginSessionToken()).toBe('boot-1:m5')
  })

  it('makes up a boot id when it cannot be read', () => {
    m.files.delete(BOOT)
    expect(loginSessionToken()).toMatch(/^\d+:/)
  })

  describe('inside a Flatpak', () => {
    beforeEach(() => {
      m.flatpak = true
      process.env.FLATPAK_ID = 'org.example.App'
    })

    it('writes a marker once and reuses it', () => {
      const first = loginSessionToken()
      expect(first).toMatch(/^boot-1:f[0-9a-f]{32}$/)
      expect(m.written).toHaveLength(1)
      expect(loginSessionToken()).toBe(first)
      expect(m.written).toHaveLength(1)
    })

    it('uses the marker another run wrote first', () => {
      m.writeFails = true
      m.files.set('/run/user/1000/app/org.example.App/we-manager-login', '')
      process.env.XDG_SESSION_ID = '9'
      expect(loginSessionToken()).toBe('boot-1:9')
    })

    it('goes without a marker when there is no app id', () => {
      delete process.env.FLATPAK_ID
      process.env.XDG_SESSION_ID = '2'
      expect(loginSessionToken()).toBe('boot-1:2')
    })
  })
})
