import { useState } from 'react'
import { normalizeVideoSegments, type VideoSegment } from '@shared/videoTrim'
import { editedParts, endOf as segmentEnd, newPart as nextPart, seamSeek as segmentSeam, slidPart } from '@shared/videoTrimEdit'

type Side = 'start' | 'end'

export function useTrimEdit(
  segments: VideoSegment[],
  duration: number | null,
  onCommit: (segments: VideoSegment[]) => Promise<void>,
  onPreview: (segments: VideoSegment[], seek?: number) => void
) {
  const [draft, setDraft] = useState<VideoSegment[] | null>(null)
  const [texts, setTexts] = useState<Record<string, string>>({})
  const [selected, setSelected] = useState(0)
  const [busy, setBusy] = useState(false)
  const rows = draft ?? segments
  const index = Math.min(selected, rows.length - 1)

  const endOf = (segment: VideoSegment) => segmentEnd(segment, duration)
  const seamSeek = (segment: VideoSegment) => segmentSeam(segment, duration)
  const newPart = () => nextPart(rows, duration)
  const slid = (side: Side, value: number) => slidPart(rows, index, side, value, duration)

  function clearText(key: string) {
    setTexts((prev) => {
      const rest = { ...prev }
      delete rest[key]
      return rest
    })
  }

  async function commit(next: VideoSegment[]) {
    setBusy(true)
    try {
      await onCommit(normalizeVideoSegments(next, duration))
    } finally {
      setDraft(null)
      setTexts({})
      setBusy(false)
    }
  }

  function slide(side: Side, value: number) {
    const moved = slid(side, value)
    if (!moved) return
    setDraft(moved.next)
    onPreview(normalizeVideoSegments(moved.next, duration), side === 'end' ? seamSeek(moved.changed) : undefined)
  }

  function commitSlide(side: Side, value: number) {
    const moved = slid(side, value)
    if (moved) void commit(moved.next)
  }

  function commitText(i: number, side: Side, text: string) {
    const next = editedParts(rows, i, side, text, duration)
    if (next) void commit(next)
    else clearText(`${i}-${side}`)
  }

  function addPart() {
    const added = newPart()
    if (!added) return
    setSelected(rows.length)
    void commit([...rows, added])
  }

  function removePart(i: number) {
    setSelected(Math.max(0, i - 1))
    void commit(rows.filter((_, j) => j !== i))
  }

  function typeText(key: string, text: string) {
    setTexts((prev) => ({ ...prev, [key]: text }))
  }

  return {
    rows, index, part: index >= 0 ? rows[index] : undefined, busy, texts,
    setSelected, endOf, seamSeek, newPart, slide, commitSlide, commit, commitText, addPart, removePart, clearText, typeText
  }
}
