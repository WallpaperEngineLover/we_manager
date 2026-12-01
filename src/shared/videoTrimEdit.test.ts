import { describe, expect, it } from 'vitest'
import { editedParts, endOf, newPart, seamSeek, slidPart, withPart } from './videoTrimEdit'

describe('endOf and seamSeek', () => {
  it('falls back to the duration for an open end', () => {
    expect(endOf({ start: 5 }, 100)).toBe(100)
    expect(endOf({ start: 5, end: 20 }, 100)).toBe(20)
    expect(endOf({ start: 5 }, null)).toBeNull()
  })

  it('starts the preview three seconds before the cut, never before the part', () => {
    expect(seamSeek({ start: 5, end: 50 }, 100)).toBe(47)
    expect(seamSeek({ start: 5, end: 6 }, 100)).toBe(5)
    expect(seamSeek({ start: 5 }, 100)).toBe(97)
    expect(seamSeek({ start: 5 }, null)).toBeUndefined()
  })
})

describe('withPart', () => {
  it('replaces one entry', () => {
    expect(withPart([{ start: 0 }, { start: 5 }], 1, { start: 6, end: 9 })).toEqual([{ start: 0 }, { start: 6, end: 9 }])
  })
})

describe('slidPart', () => {
  const rows = [{ start: 10, end: 40 }, { start: 50, end: 80 }]

  it('keeps half a second between the ends', () => {
    expect(slidPart(rows, 0, 'start', 39.9, 100)?.changed).toEqual({ start: 39.5, end: 40 })
    expect(slidPart(rows, 0, 'end', 10.1, 100)?.changed).toEqual({ start: 10, end: 10.5 })
    expect(slidPart(rows, 1, 'start', 20, 100)?.next).toEqual([rows[0], { start: 20, end: 80 }])
  })

  it('moves the start freely while the end is unknown', () => {
    expect(slidPart([{ start: 1 }], 0, 'start', 90, null)?.changed).toEqual({ start: 90 })
  })

  it('has nothing to slide without a part', () => {
    expect(slidPart([], 0, 'start', 5, 100)).toBeNull()
    expect(slidPart(rows, -1, 'end', 5, 100)).toBeNull()
  })
})

describe('editedParts', () => {
  const rows = [{ start: 10, end: 40 }]

  it('takes a typed time', () => {
    expect(editedParts(rows, 0, 'start', '0:20', 100)).toEqual([{ start: 20, end: 40 }])
    expect(editedParts(rows, 0, 'end', '1:00', 100)).toEqual([{ start: 10, end: 60 }])
  })

  it('reads an empty start as 0 and an empty end as open', () => {
    expect(editedParts(rows, 0, 'start', '  ', 100)).toEqual([{ start: 0, end: 40 }])
    expect(editedParts(rows, 0, 'end', '', 100)).toEqual([{ start: 10, end: undefined }])
  })

  it('refuses what does not parse, does not change, is too short or starts past the end', () => {
    expect(editedParts(rows, 0, 'start', 'abc', 100)).toBeNull()
    expect(editedParts(rows, 0, 'start', '0:10', 100)).toBeNull()
    expect(editedParts(rows, 0, 'end', '0:10', 100)).toBeNull()
    expect(editedParts(rows, 0, 'end', '0:10.2', 100)).toBeNull()
    expect(editedParts([{ start: 10 }], 0, 'start', '2:00', 100)).toBeNull()
  })
})

describe('newPart', () => {
  it('starts a new part where the last one ends', () => {
    expect(newPart([{ start: 0, end: 20 }], 100)).toEqual({ start: 20, end: 50 })
    expect(newPart([], 100)).toEqual({ start: 0, end: 30 })
  })

  it('has no room after an open ended part or at the end of the video', () => {
    expect(newPart([{ start: 0 }], 100)).toBeNull()
    expect(newPart([{ start: 0, end: 99.8 }], 100)).toBeNull()
  })

  it('cuts a short video in half for the first part, not the whole', () => {
    expect(newPart([], 20)).toEqual({ start: 0, end: 10 })
    expect(newPart([], 0.6)).toEqual({ start: 0, end: 0.5 })
    expect(newPart([], 0.5)).toBeNull()
  })

  it('knows no end without a duration', () => {
    expect(newPart([{ start: 0, end: 5 }], null)).toEqual({ start: 5, end: 35 })
  })
})
