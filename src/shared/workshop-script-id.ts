/**
 * The line the original editor writes into the scripts of an asset item it publishes: the item's own Workshop id, right
 * after the `'use strict'` line, so asset references inside the script keep resolving after the item is copied around. Any earlier
 * `export let __workshopId` line is dropped first, so publishing again (or an item that was exported with an old id) never keeps two.
 */
const NOTE = '// Please note: Do not remove this line or asset references may break.\n'
const ID_LINE = /^export\slet\s__workshopId.*/
// the original keeps an old note line and writes a second one on every publish; an identical one is dropped here so publishing twice stays stable
const NOTE_LINE = /^\/\/ Please note: Do not remove this line or asset references may break\.\s*$/
// the original tests `^[\w]*'use strict'[\w]*;` (a typo for whitespace), so its id line only follows an unindented, single-quoted line;
// this also takes indentation, double quotes and a space before the semicolon
// only blank lines and comments may come before it: further down it belongs to a function, where an export is an error
const STRICT_HEAD = /^(?:\s|\/\/[^\n]*\n|\/\*(?:[^*]|\*(?!\/))*\*\/)*(['"])use strict\1\s*;/

export function withWorkshopId(script: string, itemId: string): string {
  const lines = script.split('\n')
  // getline gives no empty last piece after a final newline
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop()
  const kept = lines.filter((line) => !ID_LINE.test(line) && !NOTE_LINE.test(line))
  // without a use strict line the original drops the old id line and writes none, here the pair goes to the top
  const after = STRICT_HEAD.exec(kept.join('\n'))?.[0].split('\n').length ?? 0
  kept.splice(after, 0, `${NOTE}export let __workshopId = '${itemId}';`)
  return kept.map((line) => line + '\n').join('')
}

export function stampScriptIds(value: unknown, itemId: string): boolean {
  let changed = false
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(visit)
    } else if (node !== null && typeof node === 'object') {
      const object = node as Record<string, unknown>
      if (typeof object.script === 'string') {
        const next = withWorkshopId(object.script, itemId)
        if (next !== object.script) {
          object.script = next
          changed = true
        }
        return
      }
      Object.values(object).forEach(visit)
    }
  }
  visit(value)
  return changed
}
