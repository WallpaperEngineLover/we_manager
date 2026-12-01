import { formatVideoTime, formatVideoTimeExact, type VideoSegment } from '@shared/videoTrim'
import { t } from '../../../i18n'
import { blurOnEnter } from '../../../utils/dom'

const TIME_INPUT_CLASS =
  'w-16 rounded bg-fg/5 px-1 py-0.5 text-right text-gray-300 outline-none focus:ring-1 focus:ring-accent-500 disabled:opacity-50'

interface TimeInputProps {
  text: string | undefined
  value: number | null
  placeholder: string
  disabled: boolean
  onFocus: () => void
  onType: (text: string) => void
  onCommit: (text: string) => void
  onCancel: () => void
}

export function TrimTimeInput({ text, value, placeholder, disabled, onFocus, onType, onCommit, onCancel }: TimeInputProps) {
  return (
    <input
      type="text"
      value={text ?? (value === null ? '' : formatVideoTimeExact(value))}
      placeholder={placeholder}
      disabled={disabled}
      onFocus={onFocus}
      onChange={(e) => { onType(e.target.value) }}
      onKeyDown={(e) => {
        blurOnEnter(e)
        if (e.key === 'Escape') onCancel()
      }}
      onBlur={(e) => { if (text !== undefined) onCommit(e.currentTarget.value) }}
      title={t('trim.timeHint')}
      className={TIME_INPUT_CLASS}
    />
  )
}

interface TimelineProps {
  rows: VideoSegment[]
  duration: number
  selected: number
  endOf: (segment: VideoSegment) => number | null
  onSelect: (index: number) => void
}

export function TrimTimeline({ rows, duration, selected, endOf, onSelect }: TimelineProps) {
  return (
    <div className="relative h-2.5 overflow-hidden rounded bg-fg/5">
      {(rows.length ? rows : [{ start: 0 }]).map((s, i) => {
        const start = Math.min(s.start, duration)
        const end = Math.min(endOf(s) ?? duration, duration)
        return (
          <button
            key={i}
            disabled={!rows.length}
            onClick={() => { onSelect(i) }}
            title={`${formatVideoTime(s.start)} - ${formatVideoTime(endOf(s) ?? duration)}`}
            className={`absolute inset-y-0 ${rows.length && i === selected ? 'bg-accent-400' : 'bg-accent-500/50'}`}
            style={{ left: `${(start / duration) * 100}%`, width: `${((end - start) / duration) * 100}%` }}
          />
        )
      })}
    </div>
  )
}
