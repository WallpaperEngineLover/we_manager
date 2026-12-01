import { describe, expect, it } from 'vitest'
import { parseWorkshopIdList } from './workshopIdList'

describe('parseWorkshopIdList', () => {
  it('splits on lines, spaces, commas and semicolons', () => {
    expect(parseWorkshopIdList('2901582518\n2449118188, 1234567;7654321  111111').ids).toEqual([
      '2901582518',
      '2449118188',
      '1234567',
      '7654321',
      '111111'
    ])
  })

  it('reads the id out of workshop links', () => {
    const text = 'https://steamcommunity.com/sharedfiles/filedetails/?id=2901582518&searchtext=abc\nsteamcommunity.com/workshop/filedetails/?l=german&id=2449118188'
    expect(parseWorkshopIdList(text)).toEqual({ ids: ['2901582518', '2449118188'], ignored: 0 })
  })

  it('keeps each id once and counts what it cannot read', () => {
    expect(parseWorkshopIdList('2901582518 2901582518 hello 12 https://example.com/?x=1')).toEqual({
      ids: ['2901582518'],
      ignored: 3
    })
  })

  it('gives nothing for empty input', () => {
    expect(parseWorkshopIdList(' \n\t ')).toEqual({ ids: [], ignored: 0 })
  })
})
