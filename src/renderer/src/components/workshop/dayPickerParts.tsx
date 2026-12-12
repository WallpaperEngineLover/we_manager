import { currentLanguage, t } from '../../i18n'
import { TREND_DAYS, parseIsoDate } from './workshopFilters'

export const DAY_SELECT_CLASS = 'rounded-lg bg-card px-3 py-2 text-sm text-gray-200 outline-none focus:ring-1 focus:ring-accent-500'
export const CUSTOM = 'custom'
export const CALENDAR_BUTTON_CLASS = 'rounded-lg bg-card px-2 py-2 text-gray-300 hover:bg-fg/10'

export function formatDay(value: string): string {
  return parseIsoDate(value)?.toLocaleDateString(currentLanguage()) ?? ''
}

export function TrendDayOptions() {
  return TREND_DAYS.map((days) => (
    <option key={days} value={days}>{t(`workshop.trendDays${days}`)}</option>
  ))
}
