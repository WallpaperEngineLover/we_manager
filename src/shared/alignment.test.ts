import { describe, expect, it } from 'vitest'
import { DEFAULT_ALIGNMENT, alignmentArgs, alignmentValue, isDefaultAlignment } from './alignment'

describe('alignment', () => {
  it('sends nothing for the engine defaults', () => {
    expect(alignmentArgs(undefined)).toEqual([])
    expect(alignmentArgs(DEFAULT_ALIGNMENT)).toEqual([])
    expect(isDefaultAlignment({ ...DEFAULT_ALIGNMENT })).toBe(true)
  })

  it('sends all four values once one differs', () => {
    expect(alignmentArgs({ position: 0, x: 50, y: 20, zoom: 150 })).toEqual([
      '--alignment-position',
      '0',
      '--alignment-x',
      '50',
      '--alignment-y',
      '20',
      '--alignment-zoom',
      '150'
    ])
  })

  it('writes the control file value as position,x,y,zoom', () => {
    expect(alignmentValue({ position: 10, x: 20, y: 30, zoom: 40 })).toBe('10,20,30,40')
  })
})
