import type { RefObject } from 'react'
import { SkipForward, X } from 'lucide-react'
import type { CutRange } from '@shared/video-tools'
import { formatVideoTimeExact } from '@shared/videoTrim'
import { inputClass } from './inputClass'
import { t } from '../../i18n'

export interface CutPartText {
  start: string
  end: string
}

const SEAM_LEAD = 2
const SLIDER_STEP = 10

// whole milliseconds, 1.1 * 10 is 11.000000000000002 and would count as a step more
const toSteps = (seconds: number): number => Math.round(seconds * 1000) / (1000 / SLIDER_STEP)

export function CutTimeline({ ranges, duration }: { ranges: CutRange[]; duration: number }) {
  return (
    <div className="relative h-3 overflow-hidden rounded bg-fg/10" title={t('optimize.cutJoinHint')}>
      {ranges.map((r, i) => (
        <div
          key={i}
          className="absolute inset-y-0 bg-accent-500/80"
          style={{ left: `${(r.start / duration) * 100}%`, width: `${((Math.min(r.end, duration) - r.start) / duration) * 100}%` }}
        />
      ))}
    </div>
  )
}

interface RowProps {
  index: number
  text: CutPartText
  range: CutRange | null
  selected: boolean
  duration: number
  canRemove: boolean
  showSeam: boolean
  onSelect: () => void
  onChange: (patch: Partial<CutPartText>) => void
  onSeam: (seconds: number) => void
  onRemove: () => void
}

export function CutPartRow({ index, text, range, selected, duration, canRemove, showSeam, onSelect, onChange, onSeam, onRemove }: RowProps) {
  return (
    <div onClick={onSelect} className={`flex items-center gap-2 rounded px-1 py-0.5 ${selected ? 'bg-fg/5' : ''}`}>
      <span className="w-14 text-xs text-gray-500">{t('optimize.cutPartLabel', { n: index + 1 })}</span>
      <input value={text.start} onChange={(e) => { onChange({ start: e.target.value }) }} className={`${inputClass} w-24`} />
      <span>-</span>
      <input value={text.end} onChange={(e) => { onChange({ end: e.target.value }) }} className={`${inputClass} w-24`} />
      {index === 0 && <span className="text-xs text-gray-500">/ {formatVideoTimeExact(duration)}</span>}
      {showSeam && range && (
        <button
          type="button"
          title={t('optimize.cutSeam')}
          onClick={() => { onSeam(Math.max(range.start, range.end - SEAM_LEAD)) }}
          className="rounded p-1 text-gray-400 hover:bg-fg/10"
        >
          <SkipForward size={14} />
        </button>
      )}
      {canRemove && (
        <button
          type="button"
          title={t('optimize.cutRemovePart')}
          onClick={(e) => { e.stopPropagation(); onRemove() }}
          className="ml-auto rounded p-1 text-gray-400 hover:bg-fg/10"
        >
          <X size={14} />
        </button>
      )}
    </div>
  )
}

export function CutSliders({ range, duration, onChange }: { range: CutRange; duration: number; onChange: (patch: Partial<CutPartText>) => void }) {
  const steps = toSteps(duration)
  const endMax = Math.max(1, Math.ceil(steps))
  // the end of the video sits on the last step, which can be short of a whole one, any other time on the nearest
  const endStep = Math.abs(range.end - duration) < 0.001 ? endMax : Math.min(Math.round(toSteps(range.end)), endMax)
  return (
    <>
      <input
        type="range"
        min={0}
        max={Math.max(1, Math.floor(steps))}
        value={Math.round(range.start * SLIDER_STEP)}
        onChange={(e) => { onChange({ start: formatVideoTimeExact(Number(e.target.value) / SLIDER_STEP) }) }}
        className="w-full"
      />
      <input
        type="range"
        min={0}
        max={endMax}
        value={endStep}
        onChange={(e) => { onChange({ end: formatVideoTimeExact(Math.min(Number(e.target.value) / SLIDER_STEP, duration)) }) }}
        className="w-full"
      />
    </>
  )
}

export function CutPreviewVideo({
  video,
  url,
  playError,
  onPlay,
  onError
}: {
  video: RefObject<HTMLVideoElement | null>
  url: string
  playError: boolean
  onPlay: () => void
  onError: () => void
}) {
  return (
    <div className="flex flex-col gap-1">
      <video
        ref={video}
        src={url}
        crossOrigin="anonymous"
        controls
        muted
        onPlay={onPlay}
        onError={onError}
        className="w-full rounded bg-black"
      />
      {playError && <p className="text-xs text-red-400">{t('optimize.cutPreviewUnsupported')}</p>}
    </div>
  )
}
