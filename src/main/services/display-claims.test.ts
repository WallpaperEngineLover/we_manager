import { beforeEach, describe, expect, it, vi } from 'vitest'

async function boot() {
  vi.resetModules()
  return await import('./display-claims')
}

let claims: Awaited<ReturnType<typeof boot>>

beforeEach(async () => {
  claims = await boot()
})

describe('screen use', () => {
  it('counts every launch and stop of a screen on its own', () => {
    expect(claims.screenUseCount('DP-1')).toBe(0)
    expect(claims.markScreenUsed('DP-1')).toBe(1)
    expect(claims.markScreenUsed('DP-1')).toBe(2)
    expect(claims.markScreenUsed('HDMI-A-1')).toBe(1)
    expect(claims.screenUseCount('DP-1')).toBe(2)
    expect([...claims.screenUse.keys()]).toEqual(['DP-1', 'HDMI-A-1'])
  })
})

describe('committing a launch', () => {
  it('lets a launch land unless a newer one already did', () => {
    expect(claims.commitLaunch('DP-1', 2)).toBe(true)
    expect(claims.newerLaunchLanded('DP-1', 1)).toBe(true)
    expect(claims.newerLaunchLanded('DP-1', 2)).toBe(false)
    expect(claims.commitLaunch('DP-1', 1)).toBe(false)
    expect(claims.commitLaunch('DP-1', 3)).toBe(true)
  })

  it('keeps screens apart', () => {
    claims.commitLaunch('DP-1', 5)
    expect(claims.newerLaunchLanded('HDMI-A-1', 1)).toBe(false)
    expect(claims.commitLaunch('HDMI-A-1', 1)).toBe(true)
  })
})

describe('claims', () => {
  it('make an older launch give way to a newer one that is still working', () => {
    const first = claims.claimScreen('DP-1')
    expect(claims.newerLaunchTakes('DP-1', first)).toBe(false)
    const second = claims.claimScreen('DP-1')
    expect(second).toBeGreaterThan(first)
    expect(claims.newerLaunchTakes('DP-1', first)).toBe(true)
    expect(claims.newerLaunchTakes('DP-1', second)).toBe(false)
  })

  it('end when the claiming launch lets go of its own claim', () => {
    const first = claims.claimScreen('DP-1')
    const second = claims.claimScreen('DP-1')
    claims.releaseScreen('DP-1', first)
    expect(claims.newerLaunchTakes('DP-1', first)).toBe(true)
    claims.releaseScreen('DP-1', second)
    expect(claims.newerLaunchTakes('DP-1', first)).toBe(false)
  })

  it('are not made by a stop, which only marks the screen used', () => {
    const stamp = claims.markScreenUsed('DP-1')
    expect(claims.newerLaunchTakes('DP-1', stamp - 1)).toBe(false)
  })

  it('keep the highest stamp', () => {
    claims.claimStamp('DP-1', 7)
    claims.claimStamp('DP-1', 4)
    expect(claims.newerLaunchTakes('DP-1', 6)).toBe(true)
    expect(claims.newerLaunchTakes('DP-1', 7)).toBe(false)
  })

  it('count a landed launch like a newer claim', () => {
    claims.commitLaunch('DP-1', 9)
    expect(claims.newerLaunchTakes('DP-1', 8)).toBe(true)
  })
})
