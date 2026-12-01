import { describe, expect, it, vi } from 'vitest'
import * as os from 'os'

vi.mock('electron', () => ({
  app: { getPath: () => os.tmpdir(), getLocale: () => 'en', getPreferredSystemLanguages: () => [], on: () => {} }
}))
vi.mock('electron-store', () => ({
  default: class {
    private data: Record<string, unknown>
    constructor(opts: { defaults: Record<string, unknown> }) {
      this.data = structuredClone(opts.defaults)
    }
    get(key: string): unknown {
      return this.data[key]
    }
    set(key: string, value: unknown): void {
      this.data[key] = value
    }
  }
}))

const config = await import('./config.service')

describe('the workshop lock option', () => {
  it('is off in a fresh config and can be turned on', () => {
    expect(config.getWorkshopLockEnabled()).toBe(false)
    config.setWorkshopLockEnabled(true)
    expect(config.getWorkshopLockEnabled()).toBe(true)
  })
})
