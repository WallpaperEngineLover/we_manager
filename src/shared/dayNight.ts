/**
 * Wallpaper Engine 2.9's day / night playlists, the same rules as linux-wallpaperengine's Application/DayNight: a
 * playlist holds a day and a night list (items tagged "night") and shows one of them by fixed times, by the sun at a
 * place or by the desktop's dark theme.
 */

import { isScheduledMode } from './playlistSchedule'
import { minuteOfDay } from './schedule'
import type { PlaylistSettings } from './types'

export const DAY_NIGHT_SOURCES = ['times', 'theme', 'location'] as const

export type DayNightSource = (typeof DAY_NIGHT_SOURCES)[number]

export interface DayNightSettings {
  source: DayNightSource
  /** minutes into the local day */
  sunrise: number
  sunset: number
  latitude?: number
  longitude?: number
}

const ZENITH = 1.5853349194640092
const DAY_MINUTES = 1440

function wrapDay(minutes: number): number {
  const wrapped = minutes % DAY_MINUTES
  return wrapped < 0 ? wrapped + DAY_MINUTES : wrapped
}

/** WE's minute value: the number cut to an int and wrapped into one day, 0 for anything else */
export function dayNightMinutes(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? wrapDay(Math.trunc(value)) : 0
}

export function dayOfYear(year: number, month: number, day: number): number {
  return (Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 0)) / 86_400_000
}

function solarDay(year: number, month: number, day: number): { declination: number; equationOfTime: number } {
  const gamma = (dayOfYear(year, month, day) - 1) * 0.01721420632103996
  const gamma2 = gamma + gamma
  const gamma3 = gamma * 3
  return {
    equationOfTime:
      (Math.cos(gamma) * 0.001868 + 0.000075 - Math.sin(gamma) * 0.032077 - Math.cos(gamma2) * 0.014615 -
        Math.sin(gamma2) * 0.040849) *
      229.18,
    declination:
      0.006918 - Math.cos(gamma) * 0.399912 + Math.sin(gamma) * 0.070257 - Math.cos(gamma2) * 0.006758 +
      Math.sin(gamma2) * 0.000907 - Math.cos(gamma3) * 0.002697 + Math.sin(gamma3) * 0.00148
  }
}

function hourAngleCosine(latitude: number, declination: number): number {
  const lat = (latitude * Math.PI) / 180
  return Math.cos(ZENITH) / (Math.cos(lat) * Math.cos(declination)) - Math.tan(lat) * Math.tan(declination)
}

/** sunrise and sunset in local minutes; null when the sun stays up or down all day. utcOffset: local minus UTC at noon */
export function sunTimes(latitude: number, longitude: number, year: number, month: number, day: number, utcOffset: number): [number, number] | null {
  const sun = solarDay(year, month, day)
  const cosine = hourAngleCosine(latitude, sun.declination)
  if (cosine > 1 || cosine < -1) return null
  const halfDay = ((Math.acos(cosine) * 180) / Math.PI) * 4
  const noon = 720 - longitude * 4 - sun.equationOfTime + utcOffset
  return [wrapDay(Math.floor(noon - halfDay + 0.5)), wrapDay(Math.floor(halfDay + noon + 0.5))]
}

export function polarNight(latitude: number, year: number, month: number, day: number): boolean {
  return hourAngleCosine(latitude, solarDay(year, month, day).declination) >= -1
}

export function nightBetween(sunrise: number, sunset: number, minute: number): boolean {
  if (sunrise === sunset) return false
  if (sunset >= sunrise) return minute >= sunset || minute < sunrise
  return minute >= sunset && minute < sunrise
}

export function isNightAt(settings: DayNightSettings, now: Date, darkTheme: boolean): boolean {
  if (settings.source === 'theme') return darkTheme
  const minute = minuteOfDay(now)
  if (settings.source === 'location') {
    const { latitude, longitude } = settings
    if (latitude === undefined || longitude === undefined) return false
    const year = now.getFullYear()
    const month = now.getMonth() + 1
    const day = now.getDate()
    const offset = -new Date(year, month - 1, day, 12).getTimezoneOffset()
    const times = sunTimes(latitude, longitude, year, month, day, offset)
    return times ? nightBetween(times[0], times[1], minute) : polarNight(latitude, year, month, day)
  }
  return nightBetween(settings.sunrise, settings.sunset, minute)
}

/** the clock modes choose the item themselves, a playlist in one of them keeps its day / night settings unused */
export function activeDayNight({ mode, dayNight }: Pick<PlaylistSettings, 'mode' | 'dayNight'>): DayNightSettings | undefined {
  return isScheduledMode(mode) ? undefined : dayNight
}

export function isNightItem(item: { night?: boolean }): boolean {
  return item.night ?? false
}

export function dayNightItems<T extends { night?: boolean }>(items: T[], night: boolean): T[] {
  const list = items.filter((item) => isNightItem(item) === night)
  return list.length > 0 ? list : items
}
