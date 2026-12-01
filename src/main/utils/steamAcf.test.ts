import { describe, expect, it } from 'vitest'
import { AcfParseError, listedItemIds, parseAcf, removeItemEntries } from './steamAcf'

const SAMPLE = `"AppWorkshop"
{
\t"appid"\t\t"431960"
\t"SizeOnDisk"\t\t"1000"
\t"NeedsUpdate"\t\t"0"
\t"WorkshopItemsInstalled"
\t{
\t\t"111"
\t\t{
\t\t\t"size"\t\t"10"
\t\t\t"timeupdated"\t\t"5"
\t\t\t"manifest"\t\t"900"
\t\t}
\t\t"222"
\t\t{
\t\t\t"size"\t\t"20"
\t\t\t"timeupdated"\t\t"6"
\t\t\t"manifest"\t\t"901"
\t\t}
\t}
\t"WorkshopItemDetails"
\t{
\t\t"111"
\t\t{
\t\t\t"manifest"\t\t"900"
\t\t\t"timeupdated"\t\t"5"
\t\t}
\t\t"222"
\t\t{
\t\t\t"manifest"\t\t"901"
\t\t\t"timeupdated"\t\t"6"
\t\t}
\t\t"333"
\t\t{
\t\t\t"manifest"\t\t"902"
\t\t}
\t}
}
`

describe('parseAcf', () => {
  it('reads nested blocks and values', () => {
    const root = parseAcf(SAMPLE)
    expect(root).toHaveLength(1)
    expect(root[0].key).toBe('AppWorkshop')
    const appid = root[0].children!.find((n) => n.key === 'appid')
    expect(appid?.value).toBe('431960')
  })

  it('handles escapes, comments and a byte order mark', () => {
    const root = parseAcf('﻿// note\n"a"\n{\n"k"\t"x\\"y\\\\z"\n}\n')
    expect(root[0].children![0].value).toBe('x"y\\z')
  })

  it('rejects a broken file', () => {
    expect(() => parseAcf('"a"\n{\n"k"\t"v"\n')).toThrow(AcfParseError)
    expect(() => parseAcf('"a"\n{\n}\n}\n')).toThrow(AcfParseError)
    expect(() => parseAcf('"a"\n{\n"k"\t"v\n}\n')).toThrow(AcfParseError)
    expect(() => parseAcf('"a"\n{\n"k"\n}\n')).toThrow(AcfParseError)
  })
})

describe('listedItemIds', () => {
  it('collects ids from both sections once', () => {
    expect(listedItemIds(SAMPLE).sort()).toEqual(['111', '222', '333'])
  })

  it('needs an AppWorkshop block', () => {
    expect(() => listedItemIds('"Other"\n{\n}\n')).toThrow(AcfParseError)
  })

  it('reads a file with no item sections', () => {
    expect(listedItemIds('"AppWorkshop"\n{\n\t"appid"\t\t"431960"\n}\n')).toEqual([])
  })

  it('ignores keys that are not item ids', () => {
    const text = '"AppWorkshop"\n{\n"WorkshopItemsInstalled"\n{\n"abc"\n{\n"size"\t"1"\n}\n"5"\n{\n}\n}\n}\n'
    expect(listedItemIds(text)).toEqual(['5'])
  })
})

describe('removeItemEntries', () => {
  it('cuts the entries from both sections and leaves the rest byte for byte', () => {
    const { text, removed } = removeItemEntries(SAMPLE, ['222', '333'])
    expect(removed).toBe(3)
    expect(listedItemIds(text)).toEqual(['111'])
    expect(text).toContain('"SizeOnDisk"\t\t"1000"')
    expect(text).not.toContain('901')
    expect(text).not.toContain('902')
    const expected = SAMPLE.replace(
      /\t\t"222"\n\t\t\{\n\t\t\t"size"\t\t"20"\n\t\t\t"timeupdated"\t\t"6"\n\t\t\t"manifest"\t\t"901"\n\t\t\}\n/,
      ''
    )
      .replace(/\t\t"222"\n\t\t\{\n\t\t\t"manifest"\t\t"901"\n\t\t\t"timeupdated"\t\t"6"\n\t\t\}\n/, '')
      .replace(/\t\t"333"\n\t\t\{\n\t\t\t"manifest"\t\t"902"\n\t\t\}\n/, '')
    expect(text).toBe(expected)
  })

  it('leaves the text alone for ids that are not listed', () => {
    expect(removeItemEntries(SAMPLE, ['999'])).toEqual({ text: SAMPLE, removed: 0 })
  })

  it('keeps CRLF files valid', () => {
    const crlf = SAMPLE.replace(/\n/g, '\r\n')
    const { text } = removeItemEntries(crlf, ['111'])
    expect(listedItemIds(text).sort()).toEqual(['222', '333'])
    expect(text).not.toContain('"900"')
  })

  it('can empty a section', () => {
    const { text } = removeItemEntries(SAMPLE, ['111', '222', '333'])
    expect(listedItemIds(text)).toEqual([])
    expect(() => parseAcf(text)).not.toThrow()
  })
})
