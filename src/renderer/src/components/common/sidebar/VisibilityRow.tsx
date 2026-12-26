import type { ReactNode } from 'react'
import { Eye, EyeOff, Pin } from 'lucide-react'
import clsx from 'clsx'
import { t } from '../../../i18n'

type ObjectState = 'default' | 'hidden' | 'forced'

export function objectState(objId: string, disabled: string[], enabled: string[]): ObjectState {
  if (disabled.includes(objId)) return 'hidden'
  if (enabled.includes(objId)) return 'forced'
  return 'default'
}

export function afterToggle(disabledIds: string[], enabledIds: string[], id: string): { disabled: string[]; enabled: string[] } {
  const disabled = new Set(disabledIds)
  const enabled = new Set(enabledIds)
  if (disabled.has(id)) {
    disabled.delete(id)
    enabled.add(id)
  } else if (enabled.has(id)) {
    enabled.delete(id)
  } else {
    disabled.add(id)
  }
  return { disabled: [...disabled], enabled: [...enabled] }
}

export function VisibilityRow({
  name,
  state,
  busy,
  visibleTitle,
  hiddenTitle,
  onToggle,
  children
}: {
  name: string
  state: ObjectState
  busy: boolean
  visibleTitle: string
  hiddenTitle: string
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <button
      onClick={onToggle}
      disabled={busy}
      title={state === 'default' ? visibleTitle : state === 'hidden' ? hiddenTitle : t('detail.forcedVisible')}
      className={clsx(
        'flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-xs transition-colors hover:bg-fg/5 disabled:opacity-40',
        state === 'hidden' ? 'text-gray-600' : 'text-gray-300'
      )}
    >
      {state === 'hidden' ? (
        <EyeOff size={12} className="shrink-0 text-gray-600" />
      ) : state === 'forced' ? (
        <Pin size={12} className="shrink-0 text-accent-400" />
      ) : (
        <Eye size={12} className="shrink-0 text-gray-500" />
      )}
      <span className={clsx('flex-1 truncate', state === 'hidden' && 'line-through')}>{name}</span>
      {children}
    </button>
  )
}
