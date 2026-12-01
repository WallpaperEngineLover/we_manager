#!/usr/bin/env node
// usage: node tools/check_acf.mjs <appworkshop_431960.acf> [<backup of it from before the clean-up>]
import { readFileSync } from 'node:fs'
import { listedItemIds, parseAcf, removeItemEntries, workshopItemEntries } from '../src/main/utils/steamAcf.ts'

const [current, backup] = process.argv.slice(2)
if (!current) {
  console.error('usage: node tools/check_acf.mjs <acf> [<backup>]')
  process.exit(2)
}

let failed = false
const bad = (msg) => {
  console.log(`FAIL  ${msg}`)
  failed = true
}
const ok = (msg) => console.log(`ok    ${msg}`)

function load(file) {
  const text = readFileSync(file, 'utf8')
  parseAcf(text)
  return { text, ids: listedItemIds(text) }
}

function topLevel(root) {
  const app = root.find((n) => n.key.toLowerCase() === 'appworkshop')
  return new Map((app?.children ?? []).filter((c) => c.value !== null).map((c) => [c.key, c.value]))
}

function blocks(text, root) {
  return new Map(workshopItemEntries(root).map((e) => [`${e.section}/${e.id}`, text.slice(e.node.start, e.node.end)]))
}

function describeDifferences(oldText, newText, gone) {
  const oldRoot = parseAcf(oldText)
  const newRoot = parseAcf(newText)
  const before = topLevel(oldRoot)
  const after = topLevel(newRoot)
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    if (before.get(key) !== after.get(key)) console.log(`      top level "${key}": ${before.get(key)} -> ${after.get(key)}`)
  }
  const was = blocks(oldText, oldRoot)
  const now = blocks(newText, newRoot)
  const goneSet = new Set(gone)
  let changed = 0
  let missing = 0
  for (const [key, block] of was) {
    if (goneSet.has(key.split('/')[1])) continue
    if (!now.has(key)) {
      missing++
      if (missing <= 5) console.log(`      only in the backup: ${key}`)
    } else if (now.get(key) !== block) {
      changed++
      if (changed <= 5) {
        const a = block.split(/\r?\n/).map((l) => l.trim())
        const b = now.get(key).split(/\r?\n/).map((l) => l.trim())
        const diff = [...a.filter((l) => !b.includes(l)).map((l) => `- ${l}`), ...b.filter((l) => !a.includes(l)).map((l) => `+ ${l}`)]
        console.log(`      changed block ${key}: ${diff.join(' | ') || 'whitespace only'}`)
      }
    }
  }
  let appeared = 0
  for (const key of now.keys()) if (!was.has(key)) appeared++
  console.log(`      item blocks changed: ${changed}, only in the backup: ${missing}, only in the current file: ${appeared}`)
}

let now
try {
  now = load(current)
  ok(`${current} parses, ${now.ids.length} items listed`)
} catch (err) {
  bad(`${current} does not parse: ${err.message}`)
  process.exit(1)
}

if (backup) {
  let old
  try {
    old = load(backup)
    ok(`${backup} parses, ${old.ids.length} items listed`)
  } catch (err) {
    bad(`${backup} does not parse: ${err.message}`)
    process.exit(1)
  }
  const gone = old.ids.filter((id) => !now.ids.includes(id))
  const added = now.ids.filter((id) => !old.ids.includes(id))
  console.log(`      removed ids (${gone.length}): ${gone.join(' ')}`)
  if (added.length > 0) bad(`ids that are new compared to the backup: ${added.join(' ')}`)
  else ok('no new ids')
  const rebuilt = removeItemEntries(old.text, gone).text
  if (rebuilt === now.text) ok('the current file is exactly the backup with those item blocks cut out, nothing else differs')
  else {
    bad('the current file differs from the backup in more than those item blocks (Steam may have rewritten it since, which is normal if it ran)')
    describeDifferences(old.text, now.text, gone)
  }
}

process.exit(failed ? 1 : 0)
