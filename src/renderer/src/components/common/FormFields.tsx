import type { ReactNode } from 'react'
import { FolderOpen } from 'lucide-react'
import type { MessageKey } from '@shared/i18n'
import { RATING_TAGS } from '@shared/workshop-publish'
import { t } from '../../i18n'
import { inputClass } from './inputClass'

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs text-gray-400">{label}</span>
      {children}
    </label>
  )
}

export function Select({ value, onChange, children }: { value: string; onChange: (value: string) => void; children: ReactNode }) {
  return (
    <select value={value} onChange={(e) => { onChange(e.target.value) }} className={`${inputClass} w-full`}>
      {children}
    </select>
  )
}

export function Options<L extends string>({ options, text }: { options: readonly { value: string; label: L }[]; text: (label: L) => string }) {
  return options.map((option) => (
    <option key={option.value} value={option.value}>{text(option.label)}</option>
  ))
}

export function RatingSelect({ value, onChange, children }: { value: string; onChange: (value: string) => void; children?: ReactNode }) {
  return (
    <Select value={value} onChange={onChange}>
      {children}
      {RATING_TAGS.map((tag) => (
        <option key={tag} value={tag}>{t(`tag.${tag}` as MessageKey)}</option>
      ))}
    </Select>
  )
}

export function TitleDescriptionFields({ title, description, rows, onChange }: {
  title: string
  description: string
  rows: number
  onChange: (patch: { title?: string; description?: string }) => void
}) {
  return (
    <>
      <Field label={t('publish.fieldTitle')}>
        <input value={title} onChange={(e) => { onChange({ title: e.target.value }) }} className={`${inputClass} w-full`} />
      </Field>
      <Field label={t('publish.description')}>
        <textarea
          value={description}
          rows={rows}
          onChange={(e) => { onChange({ description: e.target.value }) }}
          className={`${inputClass} w-full resize-y`}
        />
      </Field>
    </>
  )
}

export const smallButton = 'flex items-center gap-1.5 rounded-lg bg-fg/5 px-3 py-1.5 text-sm text-gray-200 hover:bg-fg/10 disabled:opacity-50'

export function ChooseFolderButton({ disabled, onClick }: { disabled?: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} disabled={disabled} className={smallButton}>
      <FolderOpen size={14} /> {t('publish.choose')}
    </button>
  )
}
