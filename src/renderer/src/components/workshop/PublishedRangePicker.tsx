import { useState } from 'react'
import { createPortal } from 'react-dom'
import { CalendarDays } from 'lucide-react'
import { ContextMenu } from '../common/ContextMenu'
import { t } from '../../i18n'
import { CALENDAR_BUTTON_CLASS, CUSTOM, DAY_SELECT_CLASS, TrendDayOptions, formatDay } from './dayPickerParts'
import { isRealDate, type PublishedRange, type TrendDays } from './workshopFilters'

interface Props {
  value: PublishedRange
  onChange: (range: PublishedRange) => void
}

function customLabel(range: { from: string; to: string }): string {
  if (range.from && range.to) return t('workshop.publishedBetween', { from: formatDay(range.from), to: formatDay(range.to) })
  if (range.from) return t('workshop.trendSince', { date: formatDay(range.from) })
  return t('workshop.publishedUntil', { date: formatDay(range.to) })
}

export default function PublishedRangePicker({ value, onChange }: Props) {
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null)
  const custom = typeof value === 'object' ? value : null
  const range = custom ?? { from: '', to: '' }
  const [draft, setDraft] = useState(range)

  function toggleCalendar(button: HTMLElement) {
    if (anchor) {
      setAnchor(null)
      return
    }
    const rect = button.getBoundingClientRect()
    setDraft(range)
    setAnchor({ x: rect.left, y: rect.bottom + 4 })
  }

  function setEnd(key: 'from' | 'to', day: string) {
    setDraft((prev) => ({ ...prev, [key]: day }))
    if (day && !isRealDate(day)) return
    const next = { ...range, [key]: day }
    onChange(next.from || next.to ? next : 'any')
  }

  return (
    <div className="flex items-center gap-1">
      <select
        value={typeof value === 'object' ? CUSTOM : value}
        title={t('workshop.publishedHint')}
        onChange={(e) => {
          const picked = e.target.value
          if (picked === CUSTOM) return
          onChange(picked === 'any' ? 'any' : (Number(picked) as TrendDays))
        }}
        className={DAY_SELECT_CLASS}
      >
        <option value="any">{t('workshop.publishedAny')}</option>
        <TrendDayOptions />
        {custom && <option value={CUSTOM}>{customLabel(custom)}</option>}
      </select>
      <button
        type="button"
        onMouseDown={(e) => { e.stopPropagation() }}
        onClick={(e) => { toggleCalendar(e.currentTarget) }}
        title={t('workshop.publishedPick')}
        aria-label={t('workshop.publishedPick')}
        aria-expanded={anchor !== null}
        className={CALENDAR_BUTTON_CLASS}
      >
        <CalendarDays size={16} />
      </button>
      {anchor &&
        createPortal(
          <ContextMenu x={anchor.x} y={anchor.y} onClose={() => { setAnchor(null) }} className="w-64 p-3">
            <div className="flex flex-col gap-2 text-gray-300">
              <span className="text-xs text-gray-500">{t('workshop.publishedHint')}</span>
              {(['from', 'to'] as const).map((end) => (
                <label key={end} className="flex items-center justify-between gap-2">
                  {t(end === 'from' ? 'workshop.publishedFrom' : 'workshop.publishedTo')}
                  <input
                    type="date"
                    value={draft[end]}
                    min={(end === 'to' && range.from) || undefined}
                    max={(end === 'from' && range.to) || undefined}
                    onChange={(e) => { setEnd(end, e.target.value) }}
                    className="rounded-lg bg-card px-2 py-1 text-sm text-gray-200 outline-none focus:ring-1 focus:ring-accent-500"
                  />
                </label>
              ))}
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setDraft({ from: '', to: '' })
                    onChange('any')
                  }}
                  className="rounded-lg bg-fg/5 px-3 py-1 text-sm hover:bg-fg/10"
                >
                  {t('common.clear')}
                </button>
                <button
                  type="button"
                  onClick={() => { setAnchor(null) }}
                  className="rounded-lg bg-accent-600 px-3 py-1 text-sm text-white hover:bg-accent-500"
                >
                  {t('common.done')}
                </button>
              </div>
            </div>
          </ContextMenu>,
          document.body
        )}
    </div>
  )
}
