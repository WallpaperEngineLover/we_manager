import { useState } from 'react'
import RangeInput from '../RangeInput'

interface Props {
  label: string
  title: string
  min: number
  max: number
  step: number
  value: number
  text: (value: number, dragging: boolean) => string
  onCommit: (value: number) => void
}

export default function SliderRow({ label, title, min, max, step, value, text, onCommit }: Props) {
  const [draft, setDraft] = useState<number | null>(null)
  const shown = draft ?? value

  return (
    <div className="px-1.5 py-1">
      <div className="mb-0.5 flex items-center justify-between text-xs text-gray-400">
        <span className="truncate" title={title}>
          {label}
        </span>
        <span className="text-gray-500">{text(shown, draft !== null)}</span>
      </div>
      <RangeInput
        min={min}
        max={max}
        step={step}
        value={shown}
        onLive={setDraft}
        onCommit={(v) => { onCommit(v); setDraft(null) }}
      />
    </div>
  )
}
