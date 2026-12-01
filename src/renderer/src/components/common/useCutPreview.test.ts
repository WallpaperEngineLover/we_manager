import { describe, expect, it } from 'vitest'
import { nextKeptStart } from './useCutPreview'

const kept = [{ start: 10, end: 20 }, { start: 40, end: 50 }]

describe('nextKeptStart', () => {
  it('leaves a position inside a kept part alone', () => {
    expect(nextKeptStart(kept, 15)).toBeNull()
    expect(nextKeptStart(kept, 10)).toBeNull()
  })

  it('jumps to the next part, and to the first one after the last', () => {
    expect(nextKeptStart(kept, 25)).toBe(40)
    expect(nextKeptStart(kept, 3)).toBe(10)
    expect(nextKeptStart(kept, 50)).toBe(10)
  })

  it('does nothing without parts', () => {
    expect(nextKeptStart([], 5)).toBeNull()
  })
})
