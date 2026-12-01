import { useEffect, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { cutRangesProblem, type CutRange } from '@shared/video-tools'
import { formatVideoTimeExact, parseVideoTime } from '@shared/videoTrim'
import Toggle from './Toggle'
import { nextKeptStart, useCutPreview } from './useCutPreview'
import { CutPartRow, CutPreviewVideo, CutSliders, CutTimeline, type CutPartText } from './CutRangesParts'
import { t } from '../../i18n'

export function partsFromRanges(ranges: CutRange[]): CutPartText[] {
  return ranges.map((r) => ({ start: formatVideoTimeExact(r.start), end: formatVideoTimeExact(r.end) }))
}

export function parseParts(parts: CutPartText[]): (CutRange | null)[] {
  return parts.map((p) => {
    const start = parseVideoTime(p.start)
    const end = parseVideoTime(p.end)
    return start === null || end === null ? null : { start, end }
  })
}

export function cutProblem(parts: CutPartText[], duration: number): 'range' | 'order' | null {
  const parsed = parseParts(parts)
  if (parsed.some((r) => r === null)) return 'range'
  return cutRangesProblem(parsed as CutRange[], duration)
}

interface Props {
  parts: CutPartText[]
  duration: number
  previewUrl: string | null
  onChange: (parts: CutPartText[]) => void
}

export default function CutRangesEditor({ parts, duration, previewUrl, onChange }: Props) {
  const [selected, setSelected] = useState(0)
  const [previewOn, setPreviewOn] = useState(false)
  const [playError, setPlayError] = useState(false)
  const video = useRef<HTMLVideoElement>(null)
  const index = Math.min(selected, parts.length - 1)
  const parsed = parseParts(parts)
  const problem = cutProblem(parts, duration)
  const valid = parsed.filter((r): r is CutRange => r !== null && r.end > r.start)
  const kept = valid.reduce((sum, r) => sum + Math.min(r.end, duration) - r.start, 0)
  const validRef = useRef<CutRange[]>([])
  const validKey = valid.map((r) => `${r.start}-${r.end}`).join(',')
  useEffect(() => {
    validRef.current = valid
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [validKey])

  function setPart(i: number, patch: Partial<CutPartText>) {
    onChange(parts.map((p, j) => (j === i ? { ...p, ...patch } : p)))
  }

  function addPart() {
    const last = parsed[parsed.length - 1]
    const from = last ? Math.min(last.end, duration) : 0
    if (from >= duration - 0.5) return
    const to = Math.min(duration, from + Math.max(1, Math.round(duration / 10)))
    setSelected(parts.length)
    onChange([...parts, { start: formatVideoTimeExact(from), end: formatVideoTimeExact(to) }])
  }

  function removePart(i: number) {
    setSelected(Math.max(0, i - 1))
    onChange(parts.filter((_, j) => j !== i))
  }

  function playFrom(seconds: number) {
    const el = video.current
    if (!el) return
    el.currentTime = seconds
    void el.play().catch(() => { setPlayError(true) })
  }

  // playback that starts in a cut-out stretch jumps to the next kept one
  function skipCutOut() {
    const el = video.current
    const jump = el ? nextKeptStart(valid, el.currentTime) : null
    if (el && jump !== null) el.currentTime = jump
  }

  useCutPreview(video, previewOn, validRef)

  const part = index >= 0 ? parsed[index] : null

  return (
    <div className="flex flex-col gap-2 text-sm text-gray-400">
      <CutTimeline ranges={valid} duration={duration} />

      {parts.map((p, i) => (
        <CutPartRow
          key={i}
          index={i}
          text={p}
          range={parsed[i]}
          selected={i === index}
          duration={duration}
          canRemove={parts.length > 1}
          showSeam={previewOn && i < parts.length - 1}
          onSelect={() => { setSelected(i) }}
          onChange={(patch) => { setPart(i, patch) }}
          onSeam={playFrom}
          onRemove={() => { removePart(i) }}
        />
      ))}

      {part && index >= 0 && <CutSliders range={part} duration={duration} onChange={(patch) => { setPart(index, patch) }} />}

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={addPart}
          className="flex items-center gap-1 rounded bg-fg/5 px-2 py-1 text-xs text-gray-300 hover:bg-fg/10"
        >
          <Plus size={12} />
          {t('optimize.cutAddPart')}
        </button>
        {!problem && <span className="text-xs text-gray-500">{t('optimize.cutResult', { length: formatVideoTimeExact(kept), parts: valid.length })}</span>}
        <label className="ml-auto flex items-center gap-2 text-xs text-gray-300">
          {t('optimize.cutPreview')}
          <Toggle on={previewOn && !!previewUrl} onClick={() => { setPreviewOn(!previewOn); setPlayError(false) }} disabled={!previewUrl} />
        </label>
      </div>

      {problem === 'range' && <p className="text-xs text-red-400">{t('optimize.errCut')}</p>}
      {problem === 'order' && <p className="text-xs text-red-400">{t('optimize.errCutOrder')}</p>}
      {!previewUrl && <p className="text-xs text-gray-500">{t('optimize.cutPreviewUnsupported')}</p>}

      {previewOn && previewUrl && (
        <CutPreviewVideo video={video} url={previewUrl} playError={playError} onPlay={skipCutOut} onError={() => { setPlayError(true) }} />
      )}
    </div>
  )
}
