import { CalendarClock, Moon, Sun } from 'lucide-react'
import clsx from 'clsx'
import type { ScheduleTrigger } from '@shared/types'
import { inputClass } from '../common/inputClass'
import { toggle } from '../../utils/array'
import { t, currentLanguage } from '../../i18n'

// 2024-01-07 was a Sunday, day 0 like Date.getDay()
function dayLabels(): string[] {
  const format = new Intl.DateTimeFormat(currentLanguage(), { weekday: 'short' })
  return Array.from({ length: 7 }, (_, day) => format.format(new Date(2024, 0, 7 + day)))
}

type TimeTrigger = Extract<ScheduleTrigger, { type: 'time' }>

function DayPicker({ trigger, onChange }: { trigger: TimeTrigger; onChange: (trigger: ScheduleTrigger) => void }) {
  return (
    <div className="flex flex-wrap gap-1">
      {dayLabels().map((label, day) => {
        const on = trigger.days.includes(day)
        return (
          <button
            key={label}
            onClick={() => { onChange({ ...trigger, days: toggle(trigger.days, day) }) }}
            className={clsx('rounded px-2 py-1 text-xs', on ? 'bg-accent-600 text-white' : 'bg-fg/5 text-gray-400 hover:text-gray-200')}
          >
            {label}
          </button>
        )
      })}
      <span className="self-center text-xs text-gray-600">{t('schedule.noneEveryDay')}</span>
    </div>
  )
}

export function describeTrigger(trigger: ScheduleTrigger): string {
  if (trigger.type === 'theme') return trigger.theme === 'dark' ? t('schedule.whenDark') : t('schedule.whenLight')
  const labels = dayLabels()
  const days = trigger.days.length === 0 || trigger.days.length === 7
    ? t('schedule.everyDay')
    : [...trigger.days].sort().map((d) => labels[d]).join(', ')
  return `${trigger.time}, ${days}`
}

export function TriggerEditor({ trigger, onChange }: { trigger: ScheduleTrigger; onChange: (trigger: ScheduleTrigger) => void }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-sm text-gray-300">
        <CalendarClock size={14} />
        <select
          value={trigger.type === 'time' ? 'time' : trigger.theme}
          onChange={(e) => {
            onChange(
              e.target.value === 'time'
                ? { type: 'time', time: '08:00', days: [] }
                : { type: 'theme', theme: e.target.value as 'dark' | 'light' }
            )
          }}
          className={inputClass}
        >
          <option value="time">{t('schedule.atTime')}</option>
          <option value="dark">{t('schedule.whenDark')}</option>
          <option value="light">{t('schedule.whenLight')}</option>
        </select>
        {trigger.type === 'time' && (
          <input type="time" value={trigger.time} onChange={(e) => { onChange({ ...trigger, time: e.target.value }) }} className={inputClass} />
        )}
        {trigger.type === 'theme' && (trigger.theme === 'dark' ? <Moon size={14} /> : <Sun size={14} />)}
      </div>
      {trigger.type === 'time' && <DayPicker trigger={trigger} onChange={onChange} />}
    </>
  )
}
