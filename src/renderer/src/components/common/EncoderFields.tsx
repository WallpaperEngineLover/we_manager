import { CRF_MAX, CRF_MIN, ENCODER_LABELS, clampCrf, type HevcEncoder, type ScaleMode } from '@shared/video-tools'
import { inputClass } from './inputClass'
import { t } from '../../i18n'

type EncoderChoice = HevcEncoder | 'auto'

export function EncoderSelect({ value, encoders, onChange }: { value: EncoderChoice; encoders: readonly HevcEncoder[]; onChange: (value: EncoderChoice) => void }) {
  return (
    <div className="flex items-center gap-2 text-sm text-gray-300">
      <span>{t('optimize.encoder')}</span>
      <select value={value} onChange={(e) => { onChange(e.target.value as EncoderChoice) }} className={inputClass}>
        <option value="auto">{t('optimize.auto')}</option>
        {encoders.map((encoder) => <option key={encoder} value={encoder}>{ENCODER_LABELS[encoder]}</option>)}
      </select>
    </div>
  )
}

export function ScaleModeRadios({ value, onChange }: { value: ScaleMode; onChange: (mode: ScaleMode) => void }) {
  return (
    <span className="flex gap-4 text-xs text-gray-300">
      {(['fit', 'fill'] as const).map((mode) => (
        <label key={mode} className="flex items-center gap-1.5">
          <input type="radio" checked={value === mode} onChange={() => { onChange(mode) }} />
          {t(`optimize.${mode}`)}
        </label>
      ))}
    </span>
  )
}

export function QualitySlider({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  return (
    <div className="flex items-center gap-2 text-sm text-gray-300">
      <span>{t('optimize.quality')}</span>
      <input type="range" min={CRF_MIN} max={CRF_MAX} step={1} value={value} onChange={(e) => { onChange(clampCrf(Number(e.target.value))) }} className="w-40" />
      <span className="w-6 text-right tabular-nums">{value}</span>
    </div>
  )
}
