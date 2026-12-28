import { Play, Plus, RotateCcw, Scissors, X } from 'lucide-react'
import { formatVideoTime, trimmedVideoLength, type VideoSegment } from '@shared/videoTrim'
import { SEAM_LEAD } from '@shared/videoTrimEdit'
import { t } from '../../../i18n'
import RangeInput from '../RangeInput'
import SidebarSection, { LiveBadge } from './SidebarSection'
import { SLIDER_STEP, useTrimEdit } from './useTrimEdit'
import { TrimTimeInput, TrimTimeline } from './VideoTrimParts'

interface Props {
  id: string
  segments: VideoSegment[]
  duration: number | null
  live: boolean
  onCommit: (segments: VideoSegment[]) => Promise<void>
  onPreview: (segments: VideoSegment[], seek?: number) => void
}

export default function VideoTrimSection({ id, segments, duration, live, onCommit, onPreview }: Props) {
  const edit = useTrimEdit(id, segments, duration, onCommit, onPreview)
  const { rows, index, part, busy, texts, endOf, seamSeek } = edit
  const trimmed = edit.committed.length > 0

  function timeInput(i: number, side: 'start' | 'end') {
    const key = `${i}-${side}`
    return (
      <TrimTimeInput
        text={texts[key]}
        value={side === 'start' ? rows[i].start : endOf(rows[i])}
        placeholder={side === 'start' ? '0:00' : t('trim.endPlaceholder')}
        onFocus={() => { edit.setSelected(i) }}
        onType={(text) => { edit.typeText(key, text) }}
        onCommit={(text) => { edit.commitText(i, side, text) }}
        onCancel={() => { edit.clearText(key) }}
      />
    )
  }

  function slider(side: 'start' | 'end') {
    if (duration === null || !part) return null
    return (
      <div className="flex items-center gap-1.5">
        <span className="w-7 text-gray-500">{side === 'start' ? t('trim.start') : t('trim.end')}</span>
        <RangeInput
          min={0}
          max={duration}
          step={SLIDER_STEP}
          value={side === 'start' ? part.start : (part.end ?? duration)}
          onLive={(next) => { edit.slide(side, next) }}
          onCommit={(value) => { edit.commitSlide(side, value) }}
          title={side === 'start' ? t('trim.startHint') : t('trim.endHint')}
        />
      </div>
    )
  }

  return (
    <SidebarSection
      icon={Scissors}
      title={t('trim.title')}
      busy={busy}
      defaultOpen={trimmed}
      badge={live && <LiveBadge />}
    >
      <div className="mb-1.5 mt-1.5 flex items-start gap-1.5 text-[11px] text-gray-600">
        <p className="flex-1">{t('trim.description')}</p>
        {trimmed && (
          <button
            onClick={() => { edit.commit([]) }}
            title={t('trim.reset')}
            className="mt-0.5 text-gray-500 hover:text-gray-300"
          >
            <RotateCcw size={11} />
          </button>
        )}
      </div>

      <div className="space-y-1.5 text-[11px] text-gray-400">
        {duration !== null && <TrimTimeline rows={rows} duration={duration} selected={index} endOf={endOf} onSelect={edit.setSelected} />}

        {rows.length === 0 && <p className="text-gray-600">{t('trim.whole')}</p>}
        {rows.map((_, i) => (
          <div key={i} className={`flex items-center gap-1.5 rounded px-1 ${i === index ? 'bg-fg/5' : ''}`}>
            <button
              onClick={() => { edit.setSelected(i) }}
              className={`flex-1 text-left ${i === index ? 'text-gray-200' : 'text-gray-500 hover:text-gray-300'}`}
            >
              {t('trim.part', { n: i + 1 })}
            </button>
            {timeInput(i, 'start')}
            <span className="text-gray-600">-</span>
            {timeInput(i, 'end')}
            <button
              onClick={() => { edit.removePart(i) }}
              title={t('trim.removePart')}
              className="text-gray-500 hover:text-red-300"
            >
              <X size={11} />
            </button>
          </div>
        ))}

        {slider('start')}
        {slider('end')}

        <div className="flex items-center gap-1.5 pt-0.5">
          <span className="flex-1 text-gray-500">
            {duration !== null &&
              trimmed &&
              t('trim.plays', { length: formatVideoTime(trimmedVideoLength(duration, rows)), total: formatVideoTime(duration) })}
          </span>
          <button
            disabled={edit.newPart() === null}
            onClick={edit.addPart}
            title={t('trim.addPartHint')}
            className="flex items-center gap-1 rounded bg-fg/10 px-1.5 py-0.5 text-[10px] text-gray-300 hover:bg-fg/15 disabled:opacity-40"
          >
            <Plus size={9} />
            {t('trim.addPart')}
          </button>
          {live && trimmed && part && seamSeek(part) !== undefined && (
            <button
              onClick={() => { onPreview(edit.committed, seamSeek(part)) }}
              title={t('trim.cutHint', { seconds: SEAM_LEAD, n: index + 1 })}
              className="flex items-center gap-1 rounded bg-fg/10 px-1.5 py-0.5 text-[10px] text-gray-300 hover:bg-fg/15"
            >
              <Play size={9} />
              {t('trim.cut')}
            </button>
          )}
        </div>
      </div>
    </SidebarSection>
  )
}
