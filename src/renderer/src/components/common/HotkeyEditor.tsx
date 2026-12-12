import { useEffect, useEffectEvent, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { RotateCcw, X } from 'lucide-react'
import clsx from 'clsx'
import {
  DEFAULT_BINDINGS,
  PLAYBACK_HOTKEYS,
  VIEW_HOTKEYS,
  actionFor,
  comboFromKey,
  comboProblem,
  isPlaybackHotkey,
  systemKeyProblem,
  type HotkeyAction,
  type HotkeyState
} from '@shared/hotkeys'
import type { MessageKey } from '@shared/i18n'
import CopyField from './CopyField'
import ToggleRow from './ToggleRow'
import { HOTKEYS_KEY, useHotkeyState } from '../../hooks/useHotkeys'
import { t } from '../../i18n'

const GROUPS: { title: MessageKey; actions: readonly HotkeyAction[] }[] = [
  { title: 'hotkeys.playbackGroup', actions: PLAYBACK_HOTKEYS },
  { title: 'hotkeys.viewGroup', actions: VIEW_HOTKEYS }
]

const actionLabel = (action: HotkeyAction): string => t(`hotkeys.action.${action}`)

const ICON_BUTTON = 'rounded p-1 text-gray-500 hover:bg-fg/10 hover:text-gray-200 disabled:opacity-30 disabled:hover:bg-transparent'

function useHotkeyRecorder(state: HotkeyState | undefined) {
  const queryClient = useQueryClient()
  const [recording, setRecording] = useState<HotkeyAction | null>(null)
  const [note, setNote] = useState<string | null>(null)

  async function apply(change: Promise<HotkeyState>) {
    queryClient.setQueryData(HOTKEYS_KEY, await change)
  }

  function assign(action: HotkeyAction, combo: string) {
    const owner = state && combo ? actionFor(state.bindings, combo) : null
    setNote(owner && owner !== action ? t('hotkeys.moved', { combo, action: actionLabel(owner) }) : null)
    void apply(window.electronAPI.hotkeys.set(action, combo))
    setRecording(null)
  }

  function record(action: HotkeyAction | null) {
    setNote(null)
    setRecording(action)
  }

  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    e.preventDefault()
    e.stopImmediatePropagation()
    if (!recording || e.repeat) return
    if (e.key === 'Escape') { record(null); return }
    const combo = comboFromKey(e)
    if (!combo) return
    if (combo === 'Backspace') { assign(recording, ''); return }
    const problem = comboProblem(combo, recording)
    // playback keys can go system-wide
    const systemProblem = state && isPlaybackHotkey(recording) ? systemKeyProblem(combo, state) : null
    if (problem) setNote(t(problem === 'reserved' ? 'hotkeys.reserved' : 'hotkeys.needsModifier', { combo }))
    else if (systemProblem) setNote(t(`hotkeys.${systemProblem}`, { combo }))
    else assign(recording, combo)
  })

  const suspend = useEffectEvent((suspended: boolean) => { void apply(window.electronAPI.hotkeys.suspend(suspended)) })

  const active = recording !== null
  useEffect(() => {
    if (!active) return
    const cancel = (): void => { setRecording(null) }
    suspend(true)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('blur', cancel)
      suspend(false)
    }
  }, [active])

  return { recording, note, record, assign, apply }
}

function HotkeyRow({ action, combo, recording, onRecord, onAssign }: {
  action: HotkeyAction
  combo: string
  recording: boolean
  onRecord: (action: HotkeyAction | null) => void
  onAssign: (action: HotkeyAction, combo: string) => void
}) {
  return (
    <div className="flex items-center gap-1 py-0.5">
      <span className="flex-1 text-xs text-gray-300">{actionLabel(action)}</span>
      <button
        type="button"
        onClick={() => { onRecord(recording ? null : action) }}
        aria-label={actionLabel(action)}
        className={clsx(
          'w-36 shrink-0 truncate rounded px-2 py-1 text-xs',
          recording ? 'bg-accent-500/30 text-accent-200 ring-1 ring-accent-500' : 'bg-fg/5 hover:bg-fg/10',
          !recording && (combo ? 'font-mono text-gray-200' : 'text-gray-600')
        )}
      >
        {recording ? t('hotkeys.record') : combo || t('hotkeys.none')}
      </button>
      <button type="button" onClick={() => { onAssign(action, '') }} disabled={!combo} title={t('hotkeys.remove')} className={ICON_BUTTON}>
        <X size={12} />
      </button>
      <button type="button" onClick={() => { onAssign(action, DEFAULT_BINDINGS[action]) }} disabled={combo === DEFAULT_BINDINGS[action]} title={t('hotkeys.restore')} className={ICON_BUTTON}>
        <RotateCcw size={12} />
      </button>
    </div>
  )
}

function SystemWide({ state, onToggle }: { state: HotkeyState; onToggle: () => void }) {
  return (
    <div>
      <ToggleRow on={state.systemWide} onToggle={onToggle} margin="" hint={t('hotkeys.systemWideHint')}>
        <span className="text-sm text-gray-300">{t('hotkeys.systemWide')}</span>
      </ToggleRow>
      {state.systemWide && state.portal && <p className="mt-1 text-xs text-yellow-500/80">{t('hotkeys.waylandHint')}</p>}
      {state.systemWide && state.problem && <p className="mt-1 text-xs text-red-400">{t(`hotkeys.problem.${state.problem}`)}</p>}
      {state.systemWide && !state.problem && state.failed.length > 0 && (
        <p className="mt-1 text-xs text-red-400">{t('hotkeys.failed', { actions: state.failed.map(actionLabel).join(', ') })}</p>
      )}
      {state.systemWide && !state.problem && state.unassigned.length > 0 && (
        <p className="mt-1 text-xs text-red-400">{t('hotkeys.unassigned', { actions: state.unassigned.map(actionLabel).join(', ') })}</p>
      )}
      {state.systemWide && state.hyprlandBinds.length > 0 && (
        <div className="mt-2 space-y-1">
          <p className="text-xs text-yellow-500/80">{t('hotkeys.hyprlandBinds')}</p>
          {state.hyprlandBinds.map((line) => <CopyField key={line} text={line} />)}
          {state.hyprlandBinds.length > 1 && <CopyField text={state.hyprlandBinds.join('\n')} label={t('hotkeys.allLines')} />}
        </div>
      )}
    </div>
  )
}

export default function HotkeyEditor() {
  const state = useHotkeyState()
  const { recording, note, record, assign, apply } = useHotkeyRecorder(state)
  if (!state) return null

  // moving to another of these controls must not rebind the system-wide keys in between
  return (
    <div className="space-y-3" onBlur={(e) => { if (recording && !e.currentTarget.contains(e.relatedTarget)) record(null) }}>
      <p className="text-xs text-gray-600">{t('hotkeys.hint')}</p>
      {GROUPS.map((group) => (
        <div key={group.title}>
          <h4 className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-gray-600">{t(group.title)}</h4>
          {group.actions.map((action) => (
            <HotkeyRow
              key={action}
              action={action}
              combo={state.bindings[action]}
              recording={recording === action}
              onRecord={record}
              onAssign={assign}
            />
          ))}
        </div>
      ))}
      {note && <p role="status" className="text-xs text-yellow-500/80">{note}</p>}
      <SystemWide state={state} onToggle={() => { record(null); void apply(window.electronAPI.hotkeys.setSystemWide(!state.systemWide)) }} />
      <button
        type="button"
        onClick={() => { record(null); void apply(window.electronAPI.hotkeys.reset()) }}
        className="rounded-lg bg-fg/5 px-3 py-1.5 text-xs text-gray-300 hover:bg-fg/10"
      >
        {t('hotkeys.restoreAll')}
      </button>
    </div>
  )
}
