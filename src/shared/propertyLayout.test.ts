import { describe, expect, it } from 'vitest'
import type { LweProperty } from './types'
import {
  checkPropertyImagePath,
  interfaceStringsFile,
  checkPropertyUrl,
  localizationTable,
  propertyLabelHtml,
  readProjectLayout,
  withProjectLayout
} from './propertyLayout'

const join = (relative: string): string => '/w/' + relative

describe('WE 2.9 property links', () => {
  it('takes web, mail and Steam workshop links', () => {
    expect(checkPropertyUrl('https://example.com/a?b=1')).toBe('https://example.com/a?b=1')
    expect(checkPropertyUrl('www.example.com')).toBe('https://www.example.com/')
    expect(checkPropertyUrl('mailto:me@example.com')).toBe('mailto:me@example.com')
    expect(checkPropertyUrl('steam://url/CommunityFilePage/123')).toBe('steam://url/CommunityFilePage/123')
  })

  it('refuses other schemes, credentials and unsafe text', () => {
    expect(checkPropertyUrl('javascript:alert(1)')).toBeNull()
    expect(checkPropertyUrl('file:///etc/passwd')).toBeNull()
    expect(checkPropertyUrl('https://user:pw@example.com')).toBeNull()
    expect(checkPropertyUrl('https://example.com/<x>')).toBeNull()
    expect(checkPropertyUrl('https://example.com/%zz')).toBeNull()
    expect(checkPropertyUrl('mailto:a@b.com,c@d.com')).toBeNull()
    expect(checkPropertyUrl('steam://url/StoreAppPage/1')).toBeNull()
    expect(checkPropertyUrl('https://example.com/' + 'a'.repeat(2000))).toBeNull()
  })
})

describe('WE 2.9 property images', () => {
  it('keeps pictures under assets/ only', () => {
    expect(checkPropertyImagePath('assets\\logo.png')).toBe('assets/logo.png')
    expect(checkPropertyImagePath('materials/logo.png')).toBeNull()
    expect(checkPropertyImagePath('assets/../project.json')).toBeNull()
    expect(checkPropertyImagePath('assets/a/../b.png')).toBeNull()
    expect(checkPropertyImagePath('assets/c:/b.png')).toBeNull()
    expect(checkPropertyImagePath('assets/run.exe')).toBeNull()
    expect(checkPropertyImagePath(7)).toBeNull()
  })
})

describe('property label Markdown', () => {
  it('renders WE\'s subset on escaped text', () => {
    expect(propertyLabelHtml('**bold** *it* ~~gone~~\nnext', true)).toBe(
      '<strong>bold</strong> <em>it</em> <s>gone</s><br>next'
    )
    expect(propertyLabelHtml('[site](https://example.com)', true)).toBe(
      '<a data-user-property-url="https://example.com/">site</a>'
    )
    expect(propertyLabelHtml('\\*not\\*', true)).toBe('*not*')
  })

  it('keeps bad links as text and never passes HTML through', () => {
    expect(propertyLabelHtml('[x](javascript:alert(1))', true)).toBe('[x](javascript:alert(1))')
    expect(propertyLabelHtml('<b onclick=x>hi</b>', true)).toBe('&lt;b onclick=x&gt;hi&lt;/b&gt;')
    expect(propertyLabelHtml('a<br>b <b>c</b> &amp; d', false)).toBe('a<br>b c &amp; d')
    expect(propertyLabelHtml('<h1 style="x">Speed</h1> <!-- old --><!-- > -->(< 1 slower, > 1 faster)', false)).toBe('Speed (&lt; 1 slower, &gt; 1 faster)')
    expect(propertyLabelHtml('[x](https://e.com/"onmouseover=")', true)).not.toContain('"onmouseover')
  })
})

describe('project layout', () => {
  const project = {
    workshopid: '3900000000',
    general: {
      localization: { 'en-us': { ui_hello: 'Hello **there**' }, 'de-de': { ui_hello: 'Hallo' } },
      properties: {
        speed: { type: 'slider', order: 3, text: 'Speed', value: 1 },
        note: { type: 'text', order: 1, text: 'ui_hello', alerttype: 'warning', icon: 'fa-info-circle' },
        line: { type: 'divider', order: 2, text: 'Section', style: 'line' },
        logo: { type: 'image', order: 0, image: 'assets/logo.png', alignment: 'fit', url: 'https://example.com' },
        broken: { type: 'image', order: 4, image: '../x.png' },
        press: { type: 'button', order: 5, text: '<i>go</i>', icon: 'not an icon' },
        bad: { type: 'text', text: 'x', alerttype: 'loud' }
      }
    }
  }

  it('reads the design-only rows with their checked parts', () => {
    const layout = readProjectLayout(project, 'en', join)
    const byName = Object.fromEntries(layout.rows.map((row) => [row.name, row]))
    expect(Object.keys(byName).sort()).toEqual(['bad', 'line', 'logo', 'note', 'press'])
    expect(byName.note.layout).toMatchObject({ alertType: 'warning', icon: 'fa-info-circle', html: 'Hello <strong>there</strong>' })
    expect(byName.line.layout).toEqual({})
    expect(byName.logo.layout).toMatchObject({ imagePath: '/w/assets/logo.png', fit: true, url: 'https://example.com/' })
    expect(byName.press.layout).toMatchObject({ html: '&lt;i&gt;go&lt;/i&gt;' })
    expect(byName.press.layout?.icon).toBeUndefined()
    expect(byName.bad.layout?.alertType).toBeUndefined()
    expect(layout.order.get('speed')).toBe(3)
  })

  it('picks the localization table like the engine', () => {
    const general = project.general
    expect(localizationTable(general, 'de').ui_hello).toBe('Hallo')
    expect(localizationTable(general, 'fr').ui_hello).toBe('Hello **there**')
    expect(localizationTable({ localization: { 'zh-chs': { a: 'x' }, 'zh-cht': { a: 'y' } } }, 'zh-TW').a).toBe('y')
    expect(localizationTable({}, 'en')).toEqual({})
  })

  it('keeps the text of a label whose translation is no text', () => {
    const project = {
      general: {
        localization: { 'en-us': { a: 5, b: '' } },
        properties: { a: { type: 'text', text: 'a' }, b: { type: 'text', text: 'b' }, c: { type: 'text', text: 'constructor' } }
      }
    }
    expect(readProjectLayout(project, 'en', join).rows.map((row) => row.layout?.html)).toEqual(['a', '', 'constructor'])
  })

  it('strips the HTML of older workshop items instead of escaping it', () => {
    const old = { ...project, workshopid: '123' }
    const press = readProjectLayout(old, 'en', join).rows.find((row) => row.name === 'press')
    expect(press?.layout?.html).toBe('go')
  })

  it('puts the engine rows and the layout rows in WE\'s order', () => {
    const engine: LweProperty[] = [
      { name: 'speed', type: 'slider', value: '1' },
      { name: 'note', type: 'text', value: '', text: 'from the engine' },
      { name: 'extra', type: 'boolean', value: '1' }
    ]
    const merged = withProjectLayout(engine, readProjectLayout(project, 'en', join))
    expect(merged.map((row) => row.name)).toEqual(['bad', 'extra', 'logo', 'note', 'line', 'speed', 'press'])
    expect(merged.filter((row) => row.name === 'note')).toHaveLength(1)
    expect(merged.find((row) => row.name === 'note')?.layout?.html).toContain('Hello')
  })
})

describe('WE 2.9 interface strings and Quick Effects rows', () => {
  it('translates ui_ keys the project has no text for with WE\'s own strings', () => {
    const project = {
      general: {
        properties: {
          hint: { type: 'text', text: 'ui_browse_quickeffect_hint', order: 1 },
          own: { type: 'text', text: 'ui_own_key', order: 2 },
          rain: { type: 'quickeffect', text: 'ui_browse_quickeffect_rain_title', value: true, order: 3 },
          snow: { type: 'quickeffect', text: 'Snow', order: 4 }
        },
        localization: { 'en-us': { ui_own_key: 'From the project' } }
      }
    }
    const strings = { ui_browse_quickeffect_hint: 'A **hint**', ui_own_key: 'From WE', ui_browse_quickeffect_rain_title: 'Rain' }
    const rows = readProjectLayout(project, 'en', join, strings).rows
    const byName = Object.fromEntries(rows.map((row) => [row.name, row]))
    expect(byName.hint.layout?.html).toBe('A <strong>hint</strong>')
    expect(byName.own.layout?.html).toBe('From the project')
    expect(byName.rain.type).toBe('quickeffect')
    expect(byName.rain.value).toBe('true')
    expect(byName.rain.layout?.html).toBe('Rain')
    expect(byName.snow.value).toBe('false')
  })

  it('picks WE\'s interface strings file like its language table', () => {
    const files = ['ui_en-us.json', 'ui_de-de.json', 'ui_zh-chs.json', 'ui_zh-cht.json', 'ui_pt-br.json', 'core_en-us.json']
    expect(interfaceStringsFile(files, 'de')).toBe('ui_de-de.json')
    expect(interfaceStringsFile(files, 'zh-TW')).toBe('ui_zh-cht.json')
    expect(interfaceStringsFile(files, 'pt')).toBe('ui_pt-br.json')
    expect(interfaceStringsFile(files, 'ko')).toBe('ui_en-us.json')
    expect(interfaceStringsFile(['core_en-us.json'], 'en')).toBeUndefined()
  })
})
