import type { ReactNode } from 'react'
import { Save } from 'lucide-react'
import { t } from '../../i18n'

export const textInputClass =
  'rounded-lg bg-fg/5 px-3 py-2 text-sm text-gray-200 outline-none focus:ring-1 focus:ring-accent-500'

// a fragment: index.css restyles the label that is the first child of a settings section
export function SectionTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <>
      <label className="block text-xs font-medium uppercase tracking-wide text-gray-500">{title}</label>
      {hint && <p className="mt-1 text-xs text-gray-600">{hint}</p>}
    </>
  )
}

export function SettingField({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <label className="mb-1 block text-xs text-gray-400">{label}</label>
      {hint && <p className="mb-2 text-xs text-gray-600">{hint}</p>}
      {children}
    </div>
  )
}

export function SaveButton({ saved, onClick, disabled, className = '' }: { saved: boolean; onClick: () => void; disabled?: boolean; className?: string }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`${className} flex items-center gap-2 rounded-lg bg-accent-600 px-4 py-2 text-sm font-medium text-white hover:bg-accent-500 disabled:opacity-50`}
    >
      <Save size={14} />
      {saved ? t('common.saved') : t('common.save')}
    </button>
  )
}

export default function SettingsCard({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section>
      <SectionTitle title={title} hint={hint} />
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  )
}
