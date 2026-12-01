import { vi } from 'vitest'

export function auto(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const cache: Record<string | symbol, unknown> = { ...overrides }
  return new Proxy(cache, {
    get: (target, key) => {
      if (key === 'then') return undefined
      if (!(key in target)) target[key] = vi.fn<(...args: unknown[]) => unknown>()
      return target[key]
    },
    has: () => true
  })
}

export const spy = (fn: unknown) => fn as ReturnType<typeof vi.fn>
