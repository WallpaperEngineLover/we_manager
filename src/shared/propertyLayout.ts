import { WE_APP_ID } from './constants'
import { asNumber, asRecord, type JsonRecord } from './jsonValues'
import type { LweProperty, PropertyLayout } from './types'

// WE 2.9's customize panel (ui/dist/scripts/scripts.js): design-only property rows, their Markdown labels and the
// checks it puts on links and images

/** Workshop items above this id get every text HTML-escaped, older ones keep their (sanitized) HTML */
const ESCAPED_WORKSHOP_ID = 3850086793

const MAX_URL_LENGTH = 2000
const SAFE_URL = /^[a-zA-Z0-9:/?#[\]@!$&'()*+,;=\-._~%]+$/
const MAIL_RECIPIENT =
  /^[a-zA-Z0-9!$&'*+_=~-]+(?:\.[a-zA-Z0-9!$&'*+_=~-]+)*@[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?)+$/
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp'])
const ALERT_TYPES = new Set(['info', 'success', 'warning', 'danger'])
const LAYOUT_TYPES = new Set(['text', 'divider', 'image', 'button', 'quickeffect'])

/** WE's link check: http(s) with a host, one mailto recipient, or a Steam workshop page / EULA link */
export function checkPropertyUrl(raw: string): string | null {
  const candidate = raw.startsWith('www.') ? 'https://' + raw : raw
  if (candidate.length > MAX_URL_LENGTH || !SAFE_URL.test(candidate) || /%(?![a-fA-F0-9]{2})/.test(candidate)) return null
  let url: URL
  try {
    url = new URL(candidate)
  } catch {
    return null
  }
  if (url.username || url.password) return null
  if (url.protocol === 'http:' || url.protocol === 'https:') {
    if (!url.hostname) return null
  } else if (url.protocol === 'mailto:') {
    if (url.search || url.hash || !MAIL_RECIPIENT.test(url.pathname)) return null
  } else if (url.protocol === 'steam:' || url.protocol === 'steamchina:') {
    const page = /^\/CommunityFilePage\/[0-9]+\/?$/.test(url.pathname) || url.pathname === `/WorkshopEula/${WE_APP_ID}/`
    if (url.hostname !== 'url' || url.port || url.search || url.hash || !page) return null
  } else {
    return null
  }
  return url.href.length <= MAX_URL_LENGTH && SAFE_URL.test(url.href) ? url.href : null
}

/** WE's image path check: "assets/..." inside the project, no drive, no empty / . / .. parts, a picture */
export function checkPropertyImagePath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const path = raw.replace(/\\/g, '/')
  const parts = path.split('/')
  const extension = /(?:\.([^.]+))?$/.exec(path)?.[1]?.toLowerCase() ?? ''
  if (parts.length < 2 || parts[0] !== 'assets' || path.includes(':') || !IMAGE_EXTENSIONS.has(extension)) return null
  return parts.some((part) => !part || part === '.' || part === '..') ? null : path
}

function escapeHtml(text: string): string {
  return text
    .replace(/&(?!(?:amp|lt|gt|quot|#39);)/gi, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function unescapeHtml(text: string): string {
  return text
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
}

/** WE's Markdown subset on already escaped text: \ escapes, [text](url), **bold**, *italic*, ~~strike~~, line breaks */
function markdown(text: string): string {
  const held: string[] = []
  const hold = (html: string): string => {
    held.push(html)
    return `\u0001${held.length - 1}\u0002`
  }
  return text
    .replace(/\\([\\*~[\]()])/g, (_m, character: string) => hold(character))
    .replace(/\[([^\]\r\n]+)\]\(([^)\r\n]+)\)/g, (whole, label: string, target: string) => {
      const url = checkPropertyUrl(unescapeHtml(target))
      return url ? hold(`<a data-user-property-url="${escapeHtml(url)}">${label}</a>`) : whole
    })
    .replace(/\*\*([^*\r\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*\r\n]+)\*/g, '<em>$1</em>')
    .replace(/~~([^~\r\n]+)~~/g, '<s>$1</s>')
    .replace(/\r\n|\r|\n/g, '<br>')
    .replace(/\u0001(\d+)\u0002/g, (_m, index: string) => held[Number(index)])
}

/**
 * A label as safe HTML. WE escapes the text of new Workshop items and sanitizes older ones; this keeps line breaks
 * of older items and drops their other tags, then escapes, so only the Markdown tags come out as HTML
 */
export function propertyLabelHtml(text: string, escapeAll: boolean): string {
  const plain = escapeAll
    ? text
    : unescapeHtml(text.replace(/<br\s*\/?>/gi, '\n').replace(/<\/?[a-z][^>]*>|<!--[\s\S]*?-->/gi, ''))
  return markdown(escapeHtml(plain))
}

const WE_LANGUAGE: Record<string, string> = { 'zh-cn': 'zh-chs', 'zh-tw': 'zh-cht', pt: 'pt-br' }

/** WE's pick of a language code: the exact one, else the language's first, else en-us */
function pickLanguage(codes: string[], language: string): string | undefined {
  const wanted = (WE_LANGUAGE[language.toLowerCase()] ?? language).toLowerCase()
  const base = wanted.split('-')[0]
  return (
    codes.find((code) => code === wanted) ??
    codes.find((code) => code === base || code.startsWith(base + '-')) ??
    codes.find((code) => code === 'en-us')
  )
}

/** the project's own localization table for the language, like the engine picks it */
export function localizationTable(general: unknown, language: string): Record<string, string> {
  const tables = new Map<string, Record<string, string>>()
  for (const [key, value] of Object.entries(asRecord(asRecord(general)?.localization) ?? {})) {
    const table = asRecord(value)
    if (table) tables.set(key.toLowerCase(), table as Record<string, string>)
  }
  const codes = [...tables.keys()]
  const code = pickLanguage(codes, language) ?? codes.find((key) => key.startsWith('en')) ?? codes[0]
  return tables.get(code) ?? {}
}

export interface ProjectLayout {
  order: Map<string, number>
  rows: LweProperty[]
}

function imageLayout(raw: JsonRecord, joinPath: (relative: string) => string): PropertyLayout | null {
  const image = checkPropertyImagePath(raw.image)
  if (!image) return null
  const layout: PropertyLayout = { imagePath: joinPath(image), fit: raw.alignment === 'fit' }
  const url = typeof raw.url === 'string' ? checkPropertyUrl(raw.url) : null
  if (url) layout.url = url
  return layout
}

/** null for an image row whose picture WE would refuse */
function rowLayout(
  raw: JsonRecord,
  label: string,
  escapeAll: boolean,
  joinPath: (relative: string) => string
): PropertyLayout | null {
  const layout = raw.type === 'image' ? imageLayout(raw, joinPath) : {}
  if (!layout) return null
  const hidesLabel = raw.type === 'image' || (raw.type === 'divider' && !!raw.style)
  if (!hidesLabel) layout.html = propertyLabelHtml(label, escapeAll)
  if (raw.type === 'text' && typeof raw.alerttype === 'string' && ALERT_TYPES.has(raw.alerttype)) {
    layout.alertType = raw.alerttype as PropertyLayout['alertType']
  }
  if (typeof raw.icon === 'string' && /^fa-[a-z0-9-]+$/.test(raw.icon)) layout.icon = raw.icon
  return layout
}

/**
 * The layout of a project.json's properties. joinPath turns the image's project path into a file path (main passes
 * the wallpaper folder join); escapeAll comes from the Workshop id
 */
export function readProjectLayout(
  project: JsonRecord,
  language: string,
  joinPath: (relative: string) => string,
  interfaceStrings: Record<string, string> = {}
): ProjectLayout {
  const general = asRecord(project.general)
  const properties = asRecord(general?.properties)
  const order = new Map<string, number>()
  const rows: LweProperty[] = []
  if (!properties) return { order, rows }

  const workshopId = Number.parseInt(String(project.workshopid ?? ''), 10)
  const escapeAll = !Number.isNaN(workshopId) && workshopId > ESCAPED_WORKSHOP_ID
  const table = localizationTable(general, language)
  // a hand-written table can hold anything, and one label that is no text would take the whole list down
  const localized = (text: unknown): string =>
    typeof text === 'string'
      ? ([table[text], text.startsWith('ui_') ? interfaceStrings[text] : undefined, text].find((found) => typeof found === 'string') ?? '')
      : ''

  for (const [name, value] of Object.entries(properties)) {
    const raw = asRecord(value)
    if (!raw) continue
    order.set(name, asNumber(raw.order) ?? 0)
    if (typeof raw.type !== 'string' || !LAYOUT_TYPES.has(raw.type)) continue

    const layout = rowLayout(raw, localized(raw.text), escapeAll, joinPath)
    if (!layout) continue
    // a Quick Effects toggle only means something to WE's editor, which rebuilds the project when it flips
    const checked = raw.type === 'quickeffect' ? String(raw.value === true) : ''
    rows.push({ name, type: raw.type as LweProperty['type'], value: checked, layout })
  }
  return { order, rows }
}

/** the engine's properties and the project's layout rows in WE's order (by order, then by name like WE's sort) */
export function withProjectLayout(properties: LweProperty[], layout: ProjectLayout): LweProperty[] {
  const orderOf = (property: LweProperty): number => layout.order.get(property.name) ?? 0
  return [...properties.filter((property) => !LAYOUT_TYPES.has(property.type)), ...layout.rows].sort(
    (a, b) => orderOf(a) - orderOf(b) || a.name.localeCompare(b.name)
  )
}

/** WE's interface strings file for a language: ui_<code>.json, the exact code, else the language's first, else en-us */
export function interfaceStringsFile(files: string[], language: string): string | undefined {
  const codes = files
    .map((file) => /^ui_([a-z0-9-]+)\.json$/i.exec(file)?.[1]?.toLowerCase())
    .filter((code): code is string => !!code)
  const code = pickLanguage(codes, language)
  return code ? `ui_${code}.json` : undefined
}
