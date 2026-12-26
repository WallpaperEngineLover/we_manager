import { WE_APP_ID } from './constants'
import { asList, asRecord, asRecords, asText, type JsonRecord } from './jsonValues'
import type { IncomingItem } from './playlistFile'

export const weGenerals = (data: JsonRecord): JsonRecord[] =>
  Object.values(data).map((profile) => asRecord(asRecord(profile)?.general)).filter((g) => g !== null)

export interface IncomingFolder {
  title: string
  items: IncomingItem[]
  subfolders: IncomingFolder[]
}

const itemKeys = (folder: JsonRecord): string[] => Object.keys(asRecord(folder.items) ?? {})

const filedCount = (folders: JsonRecord[]): number =>
  folders.reduce((sum, f) => sum + itemKeys(f).length + filedCount(asRecords(f.subfolders)), 0)

const toFolderItem = (key: string): IncomingItem => (/^\d+$/.test(key) ? { wallpaperId: key } : { file: key })

function mergeFolders(sources: JsonRecord[], into: IncomingFolder[], claimed: Set<string>): void {
  for (const source of sources) {
    const title = asText(source.title) ?? 'Untitled'
    let folder = into.find((f) => f.title === title)
    if (!folder) {
      folder = { title, items: [], subfolders: [] }
      into.push(folder)
    }
    for (const key of itemKeys(source)) {
      if (claimed.has(key)) continue
      claimed.add(key)
      folder.items.push(toFolderItem(key))
    }
    mergeFolders(asRecords(source.subfolders), folder.subfolders, claimed)
  }
}

export function readWeFolders(data: unknown): IncomingFolder[] {
  const profiles = weGenerals(asRecord(data) ?? {}).map((g) => asRecords(asRecord(g.browser)?.folders))
  const merged: IncomingFolder[] = []
  const claimed = new Set<string>()
  // a wallpaper stays where the first profile has it
  for (const folders of profiles.sort((a, b) => filedCount(b) - filedCount(a))) mergeFolders(folders, merged, claimed)
  return merged
}

export function isWeConfig(data: unknown): data is Record<string, unknown> {
  const record = asRecord(data)
  if (!record) return false
  return '?installdirectory' in record || weGenerals(record).some((g) => 'playlists' in g || 'browser' in g || 'wallpaperconfig' in g)
}

const appRulesOf = (general: JsonRecord): unknown[] => asList(asRecord(general.user)?.apprules)

export const mostAppRulesFirst = (data: JsonRecord): JsonRecord[] =>
  weGenerals(data).sort((a, b) => appRulesOf(b).length - appRulesOf(a).length)

export function weAppRules(data: unknown): unknown[] {
  const [first] = mostAppRulesFirst(asRecord(data) ?? {})
  return first ? appRulesOf(first) : []
}

const cleanDirectory = (dir: string): string => dir.replace(/\\/g, '/').replace(/\/+$/, '')

function workshopBeside(install: string): string | null {
  const program = /\/common\/wallpaper_engine$/i
  return program.test(install) ? install.replace(program, `/workshop/content/${WE_APP_ID}`) : null
}

export function weInstallDirectory(data: unknown): string | null {
  const dir = asText(asRecord(data)?.['?installdirectory'])
  return dir ? cleanDirectory(dir) : null
}

// Wallpaper Engine on Windows or under Proton spells paths with drive letters
export function weWorkshopDirectory(data: unknown): string | null {
  const install = weInstallDirectory(data)
  const workshop = install && workshopBeside(install)
  return workshop || (/"([^"]*\/workshop\/content\/431960)\/\d+\//.exec(JSON.stringify(data) ?? '')?.[1] ?? null)
}

// the install folder holds the program, not the subscriptions; the engine then gets item paths that do not exist
export function workshopFolderInsteadOfInstall(folder: string): string | null {
  const install = cleanDirectory(folder.trim())
  return /\/steamapps\/common\/[^/]+$/i.test(install) ? workshopBeside(install) : null
}

export function newWeConfig(): JsonRecord {
  return { '~': { general: { browser: { folders: [] }, playlists: [] } } }
}
