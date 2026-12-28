import { describe, expect, it } from 'vitest'
import { stampScriptIds, withWorkshopId } from './workshop-script-id'

const NOTE = '// Please note: Do not remove this line or asset references may break.\n'

describe('withWorkshopId', () => {
  it('puts the id line after the use strict line', () => {
    expect(withWorkshopId("'use strict';\n\nexport function update(v) {\n  return v;\n}\n", '42')).toBe(
      `'use strict';\n${NOTE}export let __workshopId = '42';\n\nexport function update(v) {\n  return v;\n}\n`
    )
  })

  it('replaces an id line the script already has, whatever the old id was', () => {
    const old = `'use strict';\nexport let __workshopId = '2097947622';\n\nlet a = 1;\n`
    expect(withWorkshopId(old, '7')).toBe(`'use strict';\n${NOTE}export let __workshopId = '7';\n\nlet a = 1;\n`)
    expect(withWorkshopId(withWorkshopId(old, '7'), '7')).toBe(withWorkshopId(old, '7'))
  })

  it('adds a final newline and puts the pair at the top of a script without a use strict line', () => {
    expect(withWorkshopId('let a = 1;', '9')).toBe(`${NOTE}export let __workshopId = '9';\nlet a = 1;\n`)
    expect(withWorkshopId("'use strict';", '9')).toBe(`'use strict';\n${NOTE}export let __workshopId = '9';\n`)
  })

  it('finds an indented or double-quoted use strict line and keeps the old id from being lost', () => {
    expect(withWorkshopId('  "use strict" ;\nlet a;\n', '3')).toBe(`  "use strict" ;\n${NOTE}export let __workshopId = '3';\nlet a;\n`)
    const stale = withWorkshopId("let a;\nexport let __workshopId = '1';\n", '2')
    expect(stale).toBe(`${NOTE}export let __workshopId = '2';\nlet a;\n`)
    expect(withWorkshopId(stale, '2')).toBe(stale)
  })

  it('does not follow a use strict line inside a function', () => {
    const inner = "export function update(v) {\n\t'use strict';\n\treturn v;\n}\n"
    expect(withWorkshopId(inner, '4')).toBe(`${NOTE}export let __workshopId = '4';\n${inner}`)
  })

  it('looks past comments and blank lines at the start', () => {
    const head = "/* by * me **/\r\n\r\n// moves it\r\n'use strict';\r\n"
    const stamped = withWorkshopId(`${head}let a;\r\n`, '4')
    expect(stamped).toBe(`${head}${NOTE}export let __workshopId = '4';\nlet a;\r\n`)
    expect(withWorkshopId(stamped, '4')).toBe(stamped)
  })

  it('keeps carriage returns of a Windows script and stamps only the first use strict line', () => {
    expect(withWorkshopId("'use strict';\r\nx\r\n'use strict';\r\n", '5')).toBe(
      `'use strict';\r\n${NOTE}export let __workshopId = '5';\nx\r\n'use strict';\r\n`
    )
  })
})

describe('stampScriptIds', () => {
  it('reaches scripts at every depth of an assets.json and a script.json', () => {
    const assets = {
      objects: [
        { id: 1, name: 'a', color: { script: "'use strict';\nx", value: '1 1 1' } },
        { id: 2, effects: [{ passes: [{ constantshadervalues: { size: { script: "'use strict';\ny", value: 1 } } }] }] },
        { id: 3, name: 'plain' }
      ]
    }
    expect(stampScriptIds(assets, '11')).toBe(true)
    expect(assets.objects[0]?.color?.script).toContain("export let __workshopId = '11';")
    expect(JSON.stringify(assets)).toContain("export let __workshopId = '11';")
    const script = { script: "'use strict';\nz", type: 'Vec3' }
    expect(stampScriptIds(script, '11')).toBe(true)
    expect(script.script.startsWith("'use strict';\n// Please note")).toBe(true)
  })

  it('reports no change when every script already has the line', () => {
    const doc = { script: withWorkshopId("'use strict';\nz\n", '3') }
    expect(stampScriptIds(doc, '3')).toBe(false)
    expect(stampScriptIds({ objects: [] }, '3')).toBe(false)
  })
})
