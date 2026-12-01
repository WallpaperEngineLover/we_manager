export interface AcfNode {
  key: string
  value: string | null
  children: AcfNode[] | null
  start: number
  end: number
}

export class AcfParseError extends Error {}

interface Token {
  kind: 'string' | 'open' | 'close'
  text: string
  start: number
  end: number
}

const WHITESPACE = new Set([' ', '\t', '\r', '\n', '\ufeff'])
const ESCAPES: Record<string, string> = { n: '\n', t: '\t' }

// from the opening quote; end is the index after the closing one
function readQuoted(text: string, open: number): { text: string; end: number } {
  let i = open + 1
  let out = ''
  while (i < text.length && text[i] !== '"') {
    if (text[i] === '\\' && i + 1 < text.length) {
      out += ESCAPES[text[i + 1]] ?? text[i + 1]
      i += 2
    } else {
      out += text[i++]
    }
  }
  if (i >= text.length) throw new AcfParseError('unterminated string')
  return { text: out, end: i + 1 }
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  while (i < text.length) {
    const c = text[i]
    if (WHITESPACE.has(c)) {
      i++
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++
    } else if (c === '{' || c === '}') {
      tokens.push({ kind: c === '{' ? 'open' : 'close', text: c, start: i, end: i + 1 })
      i++
    } else if (c === '"') {
      const quoted = readQuoted(text, i)
      tokens.push({ kind: 'string', text: quoted.text, start: i, end: quoted.end })
      i = quoted.end
    } else {
      throw new AcfParseError(`unexpected character at ${i}`)
    }
  }
  return tokens
}

export function parseAcf(text: string): AcfNode[] {
  const tokens = tokenize(text)
  let pos = 0

  function block(): AcfNode[] {
    const nodes: AcfNode[] = []
    while (pos < tokens.length && tokens[pos].kind !== 'close') {
      const keyToken = tokens[pos++]
      if (keyToken.kind !== 'string') throw new AcfParseError(`expected a key at ${keyToken.start}`)
      const next = tokens[pos]
      if (!next) throw new AcfParseError(`"${keyToken.text}" has no value`)
      if (next.kind === 'string') {
        pos++
        nodes.push({ key: keyToken.text, value: next.text, children: null, start: keyToken.start, end: next.end })
      } else if (next.kind === 'open') {
        pos++
        const children = block()
        const close = tokens[pos]
        if (!close || close.kind !== 'close') throw new AcfParseError(`"${keyToken.text}" is not closed`)
        pos++
        nodes.push({ key: keyToken.text, value: null, children, start: keyToken.start, end: close.end })
      } else {
        throw new AcfParseError(`"${keyToken.text}" has no value`)
      }
    }
    return nodes
  }

  const root = block()
  if (pos < tokens.length) throw new AcfParseError(`unbalanced } at ${tokens[pos].start}`)
  return root
}

function child(node: AcfNode | undefined, key: string): AcfNode | undefined {
  const wanted = key.toLowerCase()
  return node?.children?.find((c) => c.children && c.key.toLowerCase() === wanted)
}

const ITEM_SECTIONS = ['WorkshopItemsInstalled', 'WorkshopItemDetails']

export function workshopItemEntries(root: AcfNode[]): { section: string; id: string; node: AcfNode }[] {
  const app = root.find((n) => n.children && n.key.toLowerCase() === 'appworkshop')
  if (!app) throw new AcfParseError('no AppWorkshop block')
  const entries: { section: string; id: string; node: AcfNode }[] = []
  for (const section of ITEM_SECTIONS) {
    for (const item of child(app, section)?.children ?? []) {
      if (item.children && /^\d+$/.test(item.key)) entries.push({ section, id: item.key, node: item })
    }
  }
  return entries
}

export function listedItemIds(text: string): string[] {
  return [...new Set(workshopItemEntries(parseAcf(text)).map((e) => e.id))]
}

export function removeItemEntries(text: string, ids: Iterable<string>): { text: string; removed: number } {
  const drop = new Set(ids)
  const doomed = workshopItemEntries(parseAcf(text)).filter((e) => drop.has(e.id))
  const ranges = doomed.map(({ node }) => {
    let start = node.start
    while (start > 0 && (text[start - 1] === ' ' || text[start - 1] === '\t')) start--
    let end = node.end
    while (end < text.length && (text[end] === ' ' || text[end] === '\t' || text[end] === '\r')) end++
    if (text[end] === '\n') end++
    return { start, end }
  })
  ranges.sort((a, b) => b.start - a.start)
  let out = text
  for (const { start, end } of ranges) out = out.slice(0, start) + out.slice(end)
  return { text: out, removed: doomed.length }
}
