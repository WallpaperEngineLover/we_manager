import { useState } from 'react'
import { BellOff, Gauge, Loader2, Maximize, Palette, Volume2, VolumeX, Zap, ZoomIn, ZoomOut } from 'lucide-react'
import clsx from 'clsx'
import type { MessageKey } from '@shared/i18n'
import type { ScalingMode } from '@shared/types'
import { t } from '../../../i18n'
import { blurOnEnter } from '../../../utils/dom'
import { clamp } from '../../../utils/math'
import RangeInput from '../RangeInput'
import type { DraftEdit } from './useDraftCommit'

const SCALING_MODE_OPTIONS: { value: ScalingMode; label: MessageKey }[] = [
  { value: 'default', label: 'detail.scalingDefault' },
  { value: 'stretch', label: 'detail.scalingStretch' },
  { value: 'fill', label: 'detail.scalingFill' },
  { value: 'fit', label: 'detail.scalingFit' },
  { value: 'center', label: 'detail.scalingCenter' }
]

const LABEL_ROW = 'flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500'
const NUMBER_FIELD = 'rounded bg-fg/5 px-1 py-0.5 text-right normal-case text-gray-400 outline-none focus:ring-1 focus:ring-accent-500 disabled:opacity-50'

function Spinner({ show }: { show: boolean }) {
  return show ? <Loader2 size={11} className="animate-spin" /> : null
}

function DraftRange({
  edit,
  min,
  max,
  step,
  title,
  onPreview
}: {
  edit: DraftEdit<number>
  min: number
  max: number
  step?: number
  title?: string
  onPreview: (value: number) => void
}) {
  return (
    <RangeInput
      min={min}
      max={max}
      step={step}
      value={edit.value}
      disabled={edit.committing}
      title={title}
      onLive={(v) => { edit.setDraft(v); onPreview(v) }}
      onCommit={(v) => { void edit.commit(v) }}
    />
  )
}

export function ScalingRow({ mode, busy, onChange }: { mode: ScalingMode; busy: boolean; onChange: (mode: ScalingMode) => void }) {
  return (
    <div className={LABEL_ROW}>
      <Maximize size={12} />
      <span className="flex-1 text-left">{t('detail.scaling')}</span>
      <select
        value={mode}
        disabled={busy}
        onChange={(e) => { onChange(e.target.value as ScalingMode) }}
        className="w-36 rounded bg-fg/5 px-1.5 py-0.5 text-xs font-normal normal-case tracking-normal text-gray-300 outline-none disabled:opacity-50"
      >
        {SCALING_MODE_OPTIONS.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {t(opt.label)}
          </option>
        ))}
      </select>
    </div>
  )
}

export function ZoomRow({ edit, onPreview }: { edit: DraftEdit<number>; onPreview: (percent: number) => void }) {
  return (
    <div>
      <div className={clsx('mb-0.5', LABEL_ROW)}>
        {edit.value < 100 ? <ZoomOut size={12} /> : <ZoomIn size={12} />}
        <span className="flex-1 text-left">{t('detail.zoom')}</span>
        <Spinner show={edit.committing} />
        <span className="normal-case text-gray-400">{edit.value}%</span>
      </div>
      <DraftRange edit={edit} min={25} max={300} step={1} onPreview={onPreview} />
    </div>
  )
}

export function SpeedRow({ edit, onPreview }: { edit: DraftEdit<number>; onPreview: (percent: number) => void }) {
  return (
    <div>
      <div className={clsx('mb-0.5', LABEL_ROW)}>
        <Gauge size={12} />
        <span className="flex-1 text-left">{t('detail.playbackSpeed')}</span>
        <Spinner show={edit.committing} />
        <input
          type="number"
          min={10}
          max={200}
          step={5}
          value={edit.value}
          disabled={edit.committing}
          onChange={(e) => { edit.setDraft(Number(e.target.value)) }}
          onKeyDown={blurOnEnter}
          onBlur={(e) => {
            const raw = Number(e.currentTarget.value)
            void edit.commit(Number.isFinite(raw) ? clamp(raw, 10, 200) : edit.value)
          }}
          title={t('detail.speedInputHint')}
          className={clsx('w-12', NUMBER_FIELD)}
        />
        <span className="normal-case text-gray-400">%</span>
      </div>
      <DraftRange edit={edit} min={10} max={200} step={5} title={t('detail.speedHint')} onPreview={onPreview} />
    </div>
  )
}

interface AutomuteToggle {
  show: boolean
  ignored: boolean
  busy: boolean
  onToggle: () => void
}

function AutomuteIgnoreButton({ ignored, busy, onToggle }: Omit<AutomuteToggle, 'show'>) {
  return (
    <button
      onClick={onToggle}
      disabled={busy}
      title={ignored ? t('detail.automuteIgnoreOn') : t('detail.automuteIgnoreOff')}
      className={clsx(
        'flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium normal-case transition-colors disabled:opacity-40',
        ignored ? 'bg-accent-600/30 text-accent-300' : 'bg-fg/10 text-gray-300 hover:bg-fg/15'
      )}
    >
      {busy ? <Loader2 size={10} className="animate-spin" /> : <BellOff size={10} />}
      {t('detail.automuteIgnore')}
    </button>
  )
}

interface VolumeRowProps {
  edit: DraftEdit<number>
  hint: string | undefined
  automute: AutomuteToggle
  onPreview: (volume: number) => void
}

export function VolumeRow({ edit, hint, automute, onPreview }: VolumeRowProps) {
  const { show, ...toggle } = automute
  return (
    <div>
      <div className={clsx('mb-0.5', LABEL_ROW)} title={hint}>
        {edit.value === 0 ? <VolumeX size={12} /> : <Volume2 size={12} />}
        <span className="flex-1 text-left">{t('playlist.volume')}</span>
        {show && <AutomuteIgnoreButton {...toggle} />}
        <span className="normal-case text-gray-400">{Math.round((edit.value / 128) * 100)}%</span>
      </div>
      <DraftRange edit={edit} min={0} max={128} onPreview={onPreview} />
    </div>
  )
}

export function FpsRow({ edit }: { edit: DraftEdit<number | null> }) {
  const [typed, setTyped] = useState<string | null>(null)

  function commitTyped(text: string) {
    setTyped(null)
    const raw = text.trim()
    if (raw === '') {
      void edit.commit(null)
      return
    }
    const parsed = Number(raw)
    void edit.commit(Number.isFinite(parsed) ? clamp(parsed, 1, 240) : edit.value)
  }

  return (
    <div className={LABEL_ROW}>
      <Zap size={12} />
      <span className="flex-1 text-left">{t('detail.fpsLimit')}</span>
      <Spinner show={edit.committing} />
      <input
        type="number"
        min={1}
        max={240}
        step={1}
        placeholder={t('library.fpsDefault')}
        value={typed ?? edit.value ?? ''}
        disabled={edit.committing}
        onChange={(e) => { setTyped(e.target.value) }}
        onKeyDown={blurOnEnter}
        onBlur={(e) => { commitTyped(e.currentTarget.value) }}
        title={t('detail.fpsHint')}
        className={clsx('w-14', NUMBER_FIELD)}
      />
    </div>
  )
}

export function CornerColorRow({ color, busy, onChange }: { color: string; busy: boolean; onChange: (color: string) => void }) {
  return (
    <label className={LABEL_ROW}>
      <Palette size={12} />
      <span className="flex-1 text-left">{t('detail.cornerColor')}</span>
      <Spinner show={busy} />
      <input
        type="color"
        value={color}
        disabled={busy}
        onChange={(e) => { onChange(e.target.value) }}
        title={t('detail.cornerColorHint')}
        className="h-5 w-8 shrink-0 cursor-pointer rounded border border-fg/10 bg-transparent p-0 disabled:opacity-50"
      />
    </label>
  )
}
