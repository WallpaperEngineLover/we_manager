import { describe, expect, it } from 'vitest'
import { dayNightItems, dayNightMinutes, dayOfYear, isNightAt, nightBetween, polarNight, sunTimes } from './dayNight'

describe('day night playlists', () => {
  it('cuts minutes to whole ones and wraps them into a day', () => {
    expect(dayNightMinutes(420.9)).toBe(420)
    expect(dayNightMinutes(1500)).toBe(60)
    expect(dayNightMinutes(-60)).toBe(1380)
    expect(dayNightMinutes('x')).toBe(0)
  })

  it('counts the leap day only after February', () => {
    expect(dayOfYear(2024, 2, 29)).toBe(60)
    expect(dayOfYear(2024, 3, 1)).toBe(61)
    expect(dayOfYear(2100, 3, 1)).toBe(60)
  })

  it('gives the same sun times as the engine', () => {
    expect(sunTimes(52.52, 13.405, 2026, 6, 21, 120)).toEqual([283, 1293])
    expect(sunTimes(52.52, 13.405, 2026, 12, 21, 60)).toEqual([495, 954])
    expect(sunTimes(-33.87, 151.21, 2026, 1, 15, 660)).toEqual([359, 1209])
    expect(sunTimes(40.71, -74.0, 2026, 3, 20, -240)).toEqual([421, 1147])
    expect(sunTimes(78.22, 15.65, 2026, 12, 21, 60)).toBeNull()
    expect(polarNight(78.22, 2026, 12, 21)).toBe(true)
    expect(polarNight(78.22, 2026, 6, 21)).toBe(false)
  })

  it('puts the night between sunset and sunrise', () => {
    expect(nightBetween(360, 1200, 1200)).toBe(true)
    expect(nightBetween(360, 1200, 100)).toBe(true)
    expect(nightBetween(360, 1200, 700)).toBe(false)
    expect(nightBetween(1200, 360, 1199)).toBe(true)
    expect(nightBetween(1200, 360, 1200)).toBe(false)
    expect(nightBetween(600, 600, 0)).toBe(false)
  })

  it('follows the theme or the clock', () => {
    const noon = new Date(2026, 5, 21, 12, 0)
    expect(isNightAt({ source: 'theme', sunrise: 0, sunset: 0 }, noon, true)).toBe(true)
    expect(isNightAt({ source: 'times', sunrise: 360, sunset: 1200 }, noon, true)).toBe(false)
    expect(isNightAt({ source: 'location', sunrise: 0, sunset: 0 }, noon, true)).toBe(false)
  })

  it('shows the other list when the one for now is empty', () => {
    const items: { id: string; night?: boolean }[] = [{ id: 'a' }, { id: 'b', night: true }]
    expect(dayNightItems(items, true)).toEqual([{ id: 'b', night: true }])
    expect(dayNightItems(items, false)).toEqual([{ id: 'a' }])
    expect(dayNightItems<{ id: string; night?: boolean }>([{ id: 'a' }], true)).toEqual([{ id: 'a' }])
  })
})
