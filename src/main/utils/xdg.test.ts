import { afterEach, describe, expect, it, vi } from 'vitest'
import { runtimeDir } from './xdg'

afterEach(() => vi.unstubAllEnvs())

describe('runtimeDir', () => {
  it('uses the variable, else the per-user folder', () => {
    vi.stubEnv('XDG_RUNTIME_DIR', '/run/custom')
    expect(runtimeDir()).toBe('/run/custom')
    vi.stubEnv('XDG_RUNTIME_DIR', '')
    expect(runtimeDir()).toBe(`/run/user/${process.getuid?.() ?? 1000}`)
  })
})
