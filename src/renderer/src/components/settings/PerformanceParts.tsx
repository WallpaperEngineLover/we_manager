import { useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Check, Plus, Save, Trash2, TriangleAlert } from 'lucide-react'
import { globalOnlyFlags } from '@shared/engineFlags'
import type { EngineFlagPreset, EngineFlags } from '@shared/types'
import { BOOLEAN_FLAGS, CHOICE_FLAGS, FULLSCREEN_PAUSE_OPTIONS, optionLabel, presetName, isChanged } from '../../constants/engineFlags'
import { useTransientValue } from '../../hooks/useTransientFlag'
import { t, inSentence } from '../../i18n'
import ToggleRow from '../common/ToggleRow'
import { textInputClass } from './SettingsCard'

function describePreset(preset: EngineFlagPreset): string {
  const parts = BOOLEAN_FLAGS.filter((f) => preset.flags[f.key]).map((f) => inSentence(t(f.label)))
  const pause = FULLSCREEN_PAUSE_OPTIONS.find((o) => o.value === preset.flags.fullscreenPause)
  if (pause && pause.value !== 'default') parts.push(inSentence(t(pause.label)))
  for (const { key, label, fallback, options } of CHOICE_FLAGS) {
    const value = preset.flags[key]
    const option = options.find((o) => o.value === value)
    if (isChanged(value, fallback) && option) {
      parts.push(`${inSentence(t(label))} ${inSentence(optionLabel(option.label))}`)
    }
  }
  if (preset.fps) parts.push(`${preset.fps} FPS`)
  return parts.length ? parts.join(', ') : t('perf.everythingOn')
}

export function FlagSwitch({ on, onToggle, label, hint, children }: { on: boolean; onToggle: () => void; label: string; hint?: string; children?: ReactNode }) {
  return (
    <div>
      <ToggleRow on={on} onToggle={onToggle} margin="">
        <span className="text-sm text-gray-300">{label}</span>
      </ToggleRow>
      {hint && <p className="ml-12 mt-1 text-xs text-gray-600">{hint}</p>}
      {children}
    </div>
  )
}

type ChoiceFlag = (typeof CHOICE_FLAGS)[number]

export function ChoiceFlagRow({ flag, value, onChange }: { flag: ChoiceFlag; value: string | undefined; onChange: (value: string) => void }) {
  const { label, hint, note, warning, fallback, options } = flag
  return (
    <div className={note || warning ? '-mx-3 rounded-lg bg-fg/5 px-3 py-2' : undefined}>
      <label className="flex items-center gap-3 text-sm text-gray-300" title={t(hint)}>
        <span>{t(label)}</span>
        <select
          value={value ?? fallback}
          onChange={(e) => { onChange(e.target.value) }}
          className="rounded-lg bg-fg/5 px-2 py-1.5 text-sm text-gray-200 outline-none"
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {optionLabel(o.label)}
            </option>
          ))}
        </select>
      </label>
      {note && <p className="mt-1.5 border-l-2 border-fg/10 pl-2 text-xs text-gray-500">{t(note)}</p>}
      {warning && (
        <p className="mt-1.5 flex gap-2 rounded-lg bg-amber-600/15 px-3 py-2 text-xs text-amber-300 ring-1 ring-amber-500/30">
          <TriangleAlert size={13} className="mt-px shrink-0" />
          {t(warning)}
        </p>
      )}
    </div>
  )
}

function PresetRow({ preset, applied, onApply, onOverwrite, onDelete }: {
  preset: EngineFlagPreset
  applied: boolean
  onApply: () => void
  onOverwrite: () => void
  onDelete: () => void
}) {
  return (
    <div className="flex items-center gap-2 rounded-lg bg-fg/5 px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm text-gray-200">{presetName(preset)}</p>
        <p className="truncate text-xs text-gray-500">{describePreset(preset)}</p>
      </div>
      <button onClick={onApply} className="flex items-center gap-1 rounded bg-accent-600 px-2 py-1 text-xs text-white hover:bg-accent-500">
        {applied && <Check size={11} />}
        {t('common.apply')}
      </button>
      {!preset.builtIn && (
        <>
          <button onClick={onOverwrite} title={t('perf.overwritePreset')} className="rounded p-1 text-gray-500 hover:text-gray-200">
            <Save size={13} />
          </button>
          <button onClick={onDelete} title={t('perf.deletePreset')} className="rounded p-1 text-gray-500 hover:text-red-400">
            <Trash2 size={13} />
          </button>
        </>
      )}
    </div>
  )
}

interface PresetsProps {
  flags: EngineFlags
  presets: EngineFlagPreset[]
  defaultFps: number | null
  saveFlags: (next: EngineFlags) => Promise<void>
  onDefaultFpsChanged: (fps: number | null) => void
}

export function PresetsSection({ flags, presets, defaultFps, saveFlags, onDefaultFpsChanged }: PresetsProps) {
  const queryClient = useQueryClient()
  const [newName, setNewName] = useState('')
  const [appliedId, flashAppliedId] = useTransientValue<string | null>(null, 2000)

  async function savePresets(next: EngineFlagPreset[]) {
    await window.electronAPI.config.setEnginePresets(next)
    void queryClient.invalidateQueries({ queryKey: ['config'] })
  }

  async function applyPreset(preset: EngineFlagPreset) {
    // one of the user's own is a copy of the settings, and what was not set then is not in it
    await saveFlags({ ...(preset.builtIn ? flags : globalOnlyFlags(flags)), ...preset.flags })
    if (preset.fps !== undefined) {
      await window.electronAPI.config.setDefaultFps(preset.fps)
      onDefaultFpsChanged(preset.fps)
    }
    flashAppliedId(preset.id)
  }

  async function createPreset() {
    const name = newName.trim()
    if (!name) return
    setNewName('')
    await savePresets([...presets, { id: crypto.randomUUID(), name, flags: { ...flags }, fps: defaultFps }])
  }

  return (
    <>
      <p className="mt-4 text-xs font-medium text-gray-400">{t('perf.presets')}</p>
      <p className="mt-1 text-xs text-gray-600">{t('perf.presetsHint')}</p>
      <div className="mt-2 space-y-1.5">
        {presets.map((preset) => (
          <PresetRow
            key={preset.id}
            preset={preset}
            applied={appliedId === preset.id}
            onApply={() => void applyPreset(preset)}
            onOverwrite={() => void savePresets(presets.map((p) => (p.id === preset.id ? { ...p, flags: { ...flags }, fps: defaultFps } : p)))}
            onDelete={() => void savePresets(presets.filter((p) => p.id !== preset.id))}
          />
        ))}
      </div>
      <div className="mt-2 flex gap-2">
        <input
          value={newName}
          onChange={(e) => { setNewName(e.target.value) }}
          onKeyDown={(e) => void (e.key === 'Enter' && createPreset())}
          placeholder={t('perf.newPreset')}
          className={`flex-1 ${textInputClass}`}
        />
        <button
          onClick={() => void createPreset()}
          disabled={!newName.trim()}
          className="flex items-center gap-1.5 rounded-lg bg-fg/5 px-3 py-2 text-sm text-gray-300 hover:bg-fg/10 disabled:opacity-50"
        >
          <Plus size={14} />
          {t('common.save')}
        </button>
      </div>
    </>
  )
}
