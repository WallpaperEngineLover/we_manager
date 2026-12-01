import type { HevcEncoder, TrimMode, VideoProbe, VideoToolsStatus } from '@shared/video-tools'
import { CRF_MAX, CRF_MIN, ENCODER_LABELS, FPS_MAX, clampCrf } from '@shared/video-tools'
import { formatVideoTimeExact } from '@shared/videoTrim'
import CutRangesEditor from './CutRangesEditor'
import Toggle from './Toggle'
import { inputClass } from './inputClass'
import { t } from '../../i18n'
import type { OptimizeFormState } from './useOptimizeForm'
import type { optimizePlan, ScaleChoice } from '../../utils/optimizePlan'

type Plan = ReturnType<typeof optimizePlan>

export function Row({ label, hint, on, onToggle, disabled, children }: {
  label: string
  hint?: string
  on: boolean
  onToggle?: () => void
  disabled?: boolean
  children?: React.ReactNode
}) {
  return (
    <div className="rounded-lg bg-fg/5 p-3">
      <div className="flex items-center gap-3">
        <Toggle on={on} onClick={() => { onToggle?.() }} disabled={disabled || !onToggle} />
        <span className="text-sm text-gray-200">{label}</span>
      </div>
      {hint && <p className="mt-1 pl-12 text-xs text-gray-500">{hint}</p>}
      {on && children && <div className="mt-3 space-y-2 pl-12">{children}</div>}
    </div>
  )
}

export function DownscaleRow({ form, plan, choices }: { form: OptimizeFormState; plan: Plan; choices: ScaleChoice[] }) {
  const { scaleOn, setScaleOn, setTarget, customW, setCustomW, customH, setCustomH, mode, setMode, setFastCut } = form
  const { picked, outSize } = plan
  return (
    <Row
      label={t('optimize.downscale')}
      hint={choices.length === 0 && picked !== 'custom' ? t('optimize.nothingSmaller') : t('optimize.downscaleHint')}
      on={scaleOn}
      onToggle={() => { setScaleOn(!scaleOn); if (!scaleOn) setFastCut(false) }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <select value={picked} onChange={(e) => { setTarget(e.target.value) }} className={inputClass}>
          {choices.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          <option value="custom">{t('optimize.custom')}</option>
        </select>
        {picked === 'custom' && (
          <span className="flex items-center gap-1 text-sm text-gray-400">
            <input value={customW} onChange={(e) => { setCustomW(e.target.value.replace(/\D/g, '')) }} className={`${inputClass} w-20`} />
            x
            <input value={customH} onChange={(e) => { setCustomH(e.target.value.replace(/\D/g, '')) }} className={`${inputClass} w-20`} />
          </span>
        )}
      </div>
      <div className="flex gap-4 text-xs text-gray-300">
        <label className="flex items-center gap-1.5">
          <input type="radio" checked={mode === 'fit'} onChange={() => { setMode('fit') }} />
          {t('optimize.fit')}
        </label>
        <label className="flex items-center gap-1.5">
          <input type="radio" checked={mode === 'fill'} onChange={() => { setMode('fill') }} />
          {t('optimize.fill')}
        </label>
      </div>
      <p className="text-xs text-gray-500">
        {outSize ? t('optimize.resultSize', { width: outSize.width, height: outSize.height }) : t('optimize.nothingSmaller')}
      </p>
    </Row>
  )
}

export function FpsRow({ form, plan }: { form: OptimizeFormState; plan: Plan }) {
  const { fpsOn, setFpsOn, setFpsPick, fpsText, setFpsText, setFastCut } = form
  const { info, fpsChoices, fpsCanLower, fpsShown, fpsValid } = plan
  if (!info) return null
  return (
    <Row
      label={t('optimize.fps')}
      hint={fpsCanLower ? t('optimize.fpsHint') : t('optimize.fpsNothing', { fps: Math.round(info.fps) })}
      on={fpsOn && fpsCanLower}
      onToggle={fpsCanLower ? () => { setFpsOn(!fpsOn); if (!fpsOn) setFastCut(false) } : undefined}
    >
      <div className="flex flex-wrap items-center gap-2 text-sm text-gray-400">
        <select value={fpsShown} onChange={(e) => { setFpsPick(e.target.value) }} className={inputClass}>
          {fpsChoices.map((n) => <option key={n} value={n}>{t('optimize.fpsValue', { fps: n })}</option>)}
          <option value="custom">{t('optimize.custom')}</option>
        </select>
        {fpsShown === 'custom' && (
          <span className="flex items-center gap-1">
            <input value={fpsText} onChange={(e) => { setFpsText(e.target.value.replace(/\D/g, '').slice(0, 3)) }} className={`${inputClass} w-16`} />
            {t('optimize.fpsUnit')}
          </span>
        )}
      </div>
      {fpsShown === 'custom' && !fpsValid && (
        <p className="text-xs text-red-400">{t('optimize.errFpsValue', { fps: Math.round(info.fps), max: FPS_MAX })}</p>
      )}
    </Row>
  )
}

function cutHint(probe: VideoProbe | null, trimMode: TrimMode): string {
  if (!probe || probe.trim.length === 0 || trimMode === 'never') return t('optimize.cutHint')
  if (probe.trim.length > 1) return t('optimize.cutTrimPartsHint', { parts: probe.trim.length })
  return t('optimize.cutTrimHint', { start: formatVideoTimeExact(probe.trim[0].start), end: formatVideoTimeExact(probe.trim[0].end) })
}

export function CutRow({ form, plan, probe, trimMode }: { form: OptimizeFormState; plan: Plan; probe: VideoProbe | null; trimMode: TrimMode }) {
  const { setConvert, cutOn, setCutOn, cutParts, setCutParts, fastCut, setFastCut } = form
  const { info, cutCount, fastCutAllowed } = plan
  if (!info) return null
  return (
    <Row label={t('optimize.cut')} hint={cutHint(probe, trimMode)} on={cutOn} onToggle={() => { setCutOn(!cutOn) }}>
      <CutRangesEditor parts={cutParts} duration={info.duration} previewUrl={probe?.previewUrl ?? null} onChange={setCutParts} />
      {fastCutAllowed && (
        <label className="flex items-center gap-1.5 text-xs text-gray-300">
          <input type="checkbox" checked={fastCut} onChange={() => { setFastCut(!fastCut); setConvert(fastCut) }} />
          {t('optimize.fastCut')}
        </label>
      )}
      {cutOn && cutCount > 1 && <p className="text-xs text-gray-500">{t('optimize.fastCutSingle')}</p>}
    </Row>
  )
}

export function EncoderControls({ form, status }: { form: OptimizeFormState; status: VideoToolsStatus }) {
  const { encoder, setEncoder, crf, setCrf } = form
  return (
    <>
      <div className="flex items-center gap-2 text-sm text-gray-300">
        <span>{t('optimize.encoder')}</span>
        <select value={encoder} onChange={(e) => { setEncoder(e.target.value as HevcEncoder | 'auto') }} className={inputClass}>
          <option value="auto">{t('optimize.auto')}</option>
          {status.encoders.map((o) => <option key={o.encoder} value={o.encoder}>{ENCODER_LABELS[o.encoder]}</option>)}
        </select>
      </div>
      <div className="flex items-center gap-2 text-sm text-gray-300">
        <span>{t('optimize.quality')}</span>
        <input type="range" min={CRF_MIN} max={CRF_MAX} step={1} value={crf} onChange={(e) => { setCrf(clampCrf(Number(e.target.value))) }} className="w-40" />
        <span className="w-6 text-right tabular-nums">{crf}</span>
      </div>
      <p className="text-xs text-gray-500">{t('optimize.qualityHint', { min: CRF_MIN, max: CRF_MAX })}</p>
    </>
  )
}
