import type { ReactNode } from 'react'
import clsx from 'clsx'
import Toggle from './Toggle'

interface Props {
  on: boolean
  onToggle: () => void
  hint?: string
  margin?: string
  disabled?: boolean
  title?: string
  children: ReactNode
}

export default function ToggleRow({ on, onToggle, hint, margin = 'mt-3', disabled, title, children }: Props) {
  return (
    <>
      <label className={clsx(margin, 'flex items-center gap-3 cursor-pointer')} title={title}>
        <Toggle on={on} onClick={onToggle} disabled={disabled} />
        {children}
      </label>
      {hint && <p className="mt-1 text-xs text-gray-600">{hint}</p>}
    </>
  )
}
