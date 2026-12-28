import { useRef } from 'react'
import { CalendarDays } from 'lucide-react'
import { t } from '../../i18n'
import { CALENDAR_BUTTON_CLASS, CUSTOM, DAY_SELECT_CLASS, TrendDayOptions, formatDay } from './dayPickerParts'
import { earliestTrendDate, isoDate, parseIsoDate, type TrendDays, type TrendWindow } from './workshopFilters'

interface Props {
  value: TrendWindow
  onChange: (window: TrendWindow) => void
}

export default function TrendWindowPicker({ value, onChange }: Props) {
  const dateRef = useRef<HTMLInputElement>(null)
  const customDate = typeof value === 'string' && parseIsoDate(value) ? value : null

  function openCalendar() {
    const input = dateRef.current
    if (!input) return
    input.max = isoDate(new Date())
    input.min = earliestTrendDate()
    try {
      input.showPicker()
    } catch {
      input.focus()
    }
  }

  return (
    <div className="flex items-center gap-1">
      <select
        value={customDate ? CUSTOM : value}
        title={t('workshop.trendDaysHint')}
        onChange={(e) => {
          if (e.target.value === CUSTOM) openCalendar()
          else onChange(Number(e.target.value) as TrendDays)
        }}
        className={DAY_SELECT_CLASS}
      >
        <TrendDayOptions />
        <option value={CUSTOM}>
          {customDate
            ? t('workshop.trendSince', { date: formatDay(customDate) })
            : t('workshop.trendPickDate')}
        </option>
      </select>
      <div className="relative">
        <button
          type="button"
          onClick={openCalendar}
          title={t('workshop.trendPickDate')}
          aria-label={t('workshop.trendPickDate')}
          className={CALENDAR_BUTTON_CLASS}
        >
          <CalendarDays size={16} />
        </button>
        <input
          ref={dateRef}
          type="date"
          tabIndex={-1}
          aria-hidden
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => { if (parseIsoDate(e.target.value)) onChange(e.target.value) }}
          className="pointer-events-none absolute bottom-0 left-0 h-0 w-0 opacity-0"
        />
      </div>
    </div>
  )
}
