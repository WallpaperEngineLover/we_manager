import { describe, expect, it } from 'vitest'
import { cardsInMarquee, clickSelection, isMarqueeClick, marqueeRectOf } from './gridSelection'

const ids = ['a', 'b', 'c', 'd', 'e']
const none = { ctrl: false, shift: false }

describe('clickSelection', () => {
  it('toggles with ctrl or meta, whatever else is held', () => {
    expect(clickSelection(ids, null, 'b', { ctrl: true, shift: false })).toEqual({ kind: 'toggle' })
    expect(clickSelection(ids, 'a', 'c', { ctrl: true, shift: true })).toEqual({ kind: 'toggle' })
  })

  it('extends from the last click with shift, in either direction', () => {
    expect(clickSelection(ids, 'b', 'd', { ctrl: false, shift: true })).toEqual({ kind: 'range', ids: ['b', 'c', 'd'] })
    expect(clickSelection(ids, 'd', 'b', { ctrl: false, shift: true })).toEqual({ kind: 'range', ids: ['b', 'c', 'd'] })
    expect(clickSelection(ids, 'c', 'c', { ctrl: false, shift: true })).toEqual({ kind: 'range', ids: ['c'] })
  })

  it('changes nothing when the last click is not on this page', () => {
    expect(clickSelection(ids, 'gone', 'b', { ctrl: false, shift: true })).toEqual({ kind: 'range', ids: [] })
    expect(clickSelection(ids, 'b', 'gone', { ctrl: false, shift: true })).toEqual({ kind: 'range', ids: [] })
  })

  it('selects only the card for a plain click, and for shift without an earlier click', () => {
    expect(clickSelection(ids, 'a', 'c', none)).toEqual({ kind: 'single' })
    expect(clickSelection(ids, null, 'c', { ctrl: false, shift: true })).toEqual({ kind: 'single' })
  })
})

describe('marquee', () => {
  it('is a rectangle whichever way it was dragged', () => {
    expect(marqueeRectOf({ startX: 50, startY: 40, endX: 10, endY: 100 })).toEqual({ left: 10, top: 40, width: 40, height: 60 })
  })

  it('is a click when it is small in both directions', () => {
    expect(isMarqueeClick({ left: 0, top: 0, width: 4, height: 4 })).toBe(true)
    expect(isMarqueeClick({ left: 0, top: 0, width: 5, height: 1 })).toBe(false)
    expect(isMarqueeClick({ left: 0, top: 0, width: 1, height: 5 })).toBe(false)
  })

  it('touches the cards it overlaps and not the ones it only borders', () => {
    const cards = [
      { id: 'a', left: 0, top: 0, width: 100, height: 100 },
      { id: 'b', left: 110, top: 0, width: 100, height: 100 },
      { id: 'c', left: 0, top: 110, width: 100, height: 100 },
      { id: '', left: 0, top: 0, width: 500, height: 500 }
    ]
    expect(cardsInMarquee({ left: 90, top: 10, width: 30, height: 20 }, cards)).toEqual(new Set(['a', 'b']))
    expect(cardsInMarquee({ left: 100, top: 10, width: 10, height: 20 }, cards)).toEqual(new Set())
    expect(cardsInMarquee({ left: 10, top: 10, width: 10, height: 150 }, cards)).toEqual(new Set(['a', 'c']))
  })
})
