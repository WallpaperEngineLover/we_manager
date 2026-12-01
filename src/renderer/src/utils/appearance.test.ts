// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_APPEARANCE } from '@shared/appearance'

const media = vi.hoisted(() => {
  const state = { dark: true, listeners: new Set<() => void>() }
  ;(globalThis as { window?: unknown }).window ??= globalThis
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({
      get matches() { return state.dark },
      addEventListener: (_e: string, cb: () => void) => state.listeners.add(cb),
      removeEventListener: (_e: string, cb: () => void) => state.listeners.delete(cb)
    })
  })
  return state
})

const { applyAppearance, applyCachedAppearance, onSystemThemeChange } = await import('./appearance')

const root = () => document.documentElement

beforeEach(() => {
  localStorage.clear()
  delete root().dataset.theme
  delete root().dataset.translucent
  root().style.cssText = ''
  media.dark = true
})

describe('applyAppearance', () => {
  it('sets the theme and the accent on the page', () => {
    applyAppearance({ ...DEFAULT_APPEARANCE, theme: 'light', accentHue: 120, accentChroma: 0.5 }, false)
    expect(root().dataset.theme).toBe('light')
    expect(root().style.getPropertyValue('--accent-hue')).toBe('120')
    expect(root().style.getPropertyValue('--accent-chroma')).toBe('0.5')
  })

  it('follows the system theme for "system"', () => {
    applyAppearance({ ...DEFAULT_APPEARANCE, theme: 'system' }, false)
    expect(root().dataset.theme).toBe('dark')
    media.dark = false
    applyAppearance({ ...DEFAULT_APPEARANCE, theme: 'system' }, false)
    expect(root().dataset.theme).toBe('light')
  })

  it('makes the surfaces translucent only for a translucent window', () => {
    applyAppearance({ ...DEFAULT_APPEARANCE, windowOpacity: 70 }, true)
    expect(root().dataset.translucent).toBe('')
    expect(root().style.getPropertyValue('--surface-alpha')).toBe('0.7')
    applyAppearance({ ...DEFAULT_APPEARANCE, windowOpacity: 70 }, false)
    expect(root().dataset.translucent).toBeUndefined()
    expect(root().style.getPropertyValue('--surface-alpha')).toBe('')
  })

  it('remembers the look so the next start does not flash', () => {
    applyAppearance({ ...DEFAULT_APPEARANCE, theme: 'light' }, true)
    root().dataset.theme = 'dark'
    applyCachedAppearance()
    expect(root().dataset.theme).toBe('light')
    expect(root().dataset.translucent).toBe('')
  })

  it('survives a full storage and a broken cache', () => {
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
    expect(() => applyAppearance(DEFAULT_APPEARANCE, false)).not.toThrow()
    set.mockRestore()
    localStorage.setItem('appearance', '{bad')
    expect(() => applyCachedAppearance()).not.toThrow()
  })

  it('does nothing without a cached look', () => {
    applyCachedAppearance()
    expect(root().dataset.theme).toBeUndefined()
  })
})

describe('onSystemThemeChange', () => {
  it('calls back on a change until it is unsubscribed', () => {
    const cb = vi.fn<() => void>()
    const off = onSystemThemeChange(cb)
    media.listeners.forEach((l) => { l() })
    off()
    media.listeners.forEach((l) => { l() })
    expect(cb).toHaveBeenCalledTimes(1)
  })
})
