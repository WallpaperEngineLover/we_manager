import { describe, expect, it } from 'vitest'
import { hotswapFromPatch, needsRestart, reachesSplit } from './sidebarPatch'

describe('sidebar patches', () => {
  it('restarts for settings a running engine only reads at launch', () => {
    expect(needsRestart({ customArgs: '--x' })).toBe(true)
    expect(needsRestart({ disabledEffects: [] })).toBe(true)
    expect(needsRestart({ zoom: 120 })).toBe(false)
  })

  it('knows which settings a split slot takes from the wallpaper', () => {
    expect(reachesSplit({ zoom: 120 })).toBe(true)
    expect(reachesSplit({ playbackSpeed: 2 })).toBe(false)
  })

  it('maps the x-ray flags to one mode, only when one of them changed', () => {
    expect(hotswapFromPatch({ xrayDisabled: true }).xray).toBe('disabled')
    expect(hotswapFromPatch({ xrayFullReveal: true }).xray).toBe('full')
    expect(hotswapFromPatch({ xrayFullReveal: false }).xray).toBe('normal')
    expect(hotswapFromPatch({ zoom: 100 }).xray).toBeUndefined()
  })

  it('sends an empty segment list when the trim was cleared', () => {
    expect(hotswapFromPatch({ videoSegments: undefined }).videoSegments).toEqual([])
    expect(hotswapFromPatch({ zoom: 1 }).videoSegments).toBeUndefined()
  })
})
