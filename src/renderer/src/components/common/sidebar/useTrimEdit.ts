import { useState } from 'react'
import { normalizeVideoSegments, type VideoSegment } from '@shared/videoTrim'
import { editedParts, endOf as segmentEnd, newPart as nextPart, seamSeek as segmentSeam, slidPart } from '@shared/videoTrimEdit'
import { useDraftCommit } from './useDraftCommit'

type Side = 'start' | 'end'

export const SLIDER_STEP = 0.1

export function useTrimEdit(
  scope: string,
  segments: VideoSegment[],
  duration: number | null,
  onCommit: (segments: VideoSegment[]) => Promise<void>,
  onPreview: (segments: VideoSegment[], seek?: number) => void
) {
  const edit = useDraftCommit(scope, segments, onCommit)
  const [texts, setTexts] = useState<Record<string, string>>({})
  const [selected, setSelected] = useState(0)
  const rows = edit.value
  const index = Math.min(selected, rows.length - 1)

  const endOf = (segment: VideoSegment) => segmentEnd(segment, duration)
  const seamSeek = (segment: VideoSegment) => segmentSeam(segment, duration)
  const newPart = () => nextPart(rows, duration)

  // the last whole step can be short of the video's end
  function slid(side: Side, value: number) {
    const atEnd = side === 'end' && duration !== null && value + SLIDER_STEP > duration + 1e-6
    return slidPart(rows, index, side, atEnd ? duration : value, duration)
  }

  function clearText(key: string) {
    setTexts((prev) => {
      const rest = { ...prev }
      delete rest[key]
      return rest
    })
  }

  function commit(next: VideoSegment[]) {
    setTexts({})
    edit.commit(normalizeVideoSegments(next, duration))
  }

  function slide(side: Side, value: number) {
    const moved = slid(side, value)
    if (!moved) return
    edit.setDraft(moved.next)
    onPreview(normalizeVideoSegments(moved.next, duration), side === 'end' ? seamSeek(moved.changed) : undefined)
  }

  function commitSlide(side: Side, value: number) {
    const moved = slid(side, value)
    if (moved) commit(moved.next)
  }

  function commitText(i: number, side: Side, text: string) {
    const next = editedParts(rows, i, side, text, duration)
    if (next) commit(next)
    else clearText(`${i}-${side}`)
  }

  function addPart() {
    const added = newPart()
    if (!added) return
    setSelected(rows.length)
    commit([...rows, added])
  }

  function removePart(i: number) {
    setSelected(Math.max(0, i - 1))
    commit(rows.filter((_, j) => j !== i))
  }

  function typeText(key: string, text: string) {
    setTexts((prev) => ({ ...prev, [key]: text }))
  }

  return {
    rows, index, part: index >= 0 ? rows[index] : undefined, busy: edit.committing, committed: edit.committed, texts,
    setSelected, endOf, seamSeek, newPart, slide, commitSlide, commit, commitText, addPart, removePart, clearText, typeText
  }
}
