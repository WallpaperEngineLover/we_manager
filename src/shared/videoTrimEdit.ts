import { parseVideoTime, type VideoSegment } from './videoTrim'

export const MIN_LENGTH = 0.5
// preview starts this long before a cut
export const SEAM_LEAD = 3
export const NEW_PART_LENGTH = 30

export function endOf(segment: VideoSegment, duration: number | null): number | null {
  return segment.end ?? duration
}

export function seamSeek(segment: VideoSegment, duration: number | null): number | undefined {
  const end = endOf(segment, duration)
  return end === null ? undefined : Math.max(segment.start, end - SEAM_LEAD)
}

export function withPart(rows: VideoSegment[], i: number, changed: VideoSegment): VideoSegment[] {
  return rows.map((s, j) => (j === i ? changed : s))
}

export function slidPart(
  rows: VideoSegment[],
  index: number,
  side: 'start' | 'end',
  value: number,
  duration: number | null
): { changed: VideoSegment; next: VideoSegment[] } | null {
  const part = index >= 0 ? rows[index] : undefined
  if (!part) return null
  const end = endOf(part, duration)
  const changed =
    side === 'start'
      ? { ...part, start: end === null ? value : Math.min(value, end - MIN_LENGTH) }
      : { ...part, end: Math.max(value, part.start + MIN_LENGTH) }
  return { changed, next: withPart(rows, index, changed) }
}

export function editedParts(
  rows: VideoSegment[],
  i: number,
  side: 'start' | 'end',
  text: string,
  duration: number | null
): VideoSegment[] | null {
  const value = text.trim() === '' ? (side === 'start' ? 0 : undefined) : parseVideoTime(text)
  if (value === null) return null
  const changed = { ...rows[i], [side]: value }
  if (changed.start === rows[i].start && changed.end === rows[i].end) return null
  const length = (changed.end ?? duration ?? Infinity) - changed.start
  if (length < MIN_LENGTH || (duration !== null && changed.start >= duration)) return null
  return withPart(rows, i, changed)
}

export function newPart(rows: VideoSegment[], duration: number | null): VideoSegment | null {
  const last = rows[rows.length - 1]
  const start = last ? last.end : 0
  if (start === undefined) return null
  if (duration === null) return { start, end: start + NEW_PART_LENGTH }
  if (start > duration - MIN_LENGTH) return null
  // a first part covering the whole video would normalize away to "no trim"
  const wholeVideo = rows.length === 0 && duration <= NEW_PART_LENGTH
  const length = wholeVideo ? Math.floor((duration / 2) * 10) / 10 : NEW_PART_LENGTH
  const end = Math.min(start + Math.max(length, MIN_LENGTH), duration)
  return wholeVideo && end >= duration ? null : { start, end }
}
