import { afterEach, describe, expect, it, vi } from 'vitest'
import { configHome, execWord, runtimeDir } from './xdg'

afterEach(() => vi.unstubAllEnvs())

describe('configHome', () => {
  it('takes an absolute XDG_CONFIG_HOME only', () => {
    expect(configHome({ XDG_CONFIG_HOME: '/conf' })).toBe('/conf')
    expect(configHome({ XDG_CONFIG_HOME: 'conf' })).toMatch(/\/\.config$/)
    expect(configHome({})).toMatch(/\/\.config$/)
  })
})

describe('execWord', () => {
  it('escapes for the quotes and then for the entry itself', () => {
    expect(execWord('/opt/we')).toBe('/opt/we')
    expect(execWord('/a b/we')).toBe('"/a b/we"')
    expect(execWord('/a$b/we')).toBe(String.raw`"/a\\$b/we"`)
    expect(execWord('/a\\b')).toBe(String.raw`"/a\\\\b"`)
  })
})

describe('runtimeDir', () => {
  it('uses the variable, else the per-user folder', () => {
    vi.stubEnv('XDG_RUNTIME_DIR', '/run/custom')
    expect(runtimeDir()).toBe('/run/custom')
    vi.stubEnv('XDG_RUNTIME_DIR', '')
    expect(runtimeDir()).toBe(`/run/user/${process.getuid?.() ?? 1000}`)
  })
})
