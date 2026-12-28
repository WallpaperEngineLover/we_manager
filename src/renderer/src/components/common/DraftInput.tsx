import { useState, type InputHTMLAttributes } from 'react'
import { blurOnEnter } from '../../utils/dom'

interface Props extends Pick<InputHTMLAttributes<HTMLInputElement>, 'type' | 'step' | 'min' | 'max' | 'placeholder' | 'title' | 'disabled' | 'className'> {
  saved: string
  commit: (text: string) => void
}

/** Saved when it is left or with Enter: half a number or time is one of its own */
export default function DraftInput({ saved, commit, ...input }: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      {...input}
      value={draft ?? saved}
      onChange={(e) => { setDraft(e.target.value) }}
      onBlur={(e) => {
        if (draft !== null && draft !== saved && !e.currentTarget.validity.badInput) commit(draft)
        setDraft(null)
      }}
      onKeyDown={blurOnEnter}
    />
  )
}
