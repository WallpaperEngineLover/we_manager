import * as fs from 'fs'
import * as path from 'path'
import { isDeepStrictEqual } from 'util'
import { activeDayNight, isNightItem } from '@shared/dayNight'
import { isScheduledMode } from '@shared/playlistSchedule'
import type { Playlist, PlaylistItem, WallpaperFolder, WallpaperMeta } from '@shared/types'
import {
  PlaylistFileError,
  addToWeConfig,
  buildOwnFile,
  isNumberedCopy,
  parsePlaylistFile,
  sunPlace,
  toWePlaylist,
  type ExportItem,
  type IncomingItem,
  type FolderPlaylist,
  type FolderRestore,
  type IncomingPlaylist,
  type ParsedPlaylistFile,
  type PlaylistExportResult,
  type PlaylistFileKind,
  type PlaylistImportResult
} from '@shared/playlistFile'
import { isWeConfig, newWeConfig, readWeFolders, weInstallDirectory, weWorkshopDirectory } from '@shared/weConfig'
import { addPlaylist, getAllPlaylists, getPlaylist } from './playlist.service'
import { deleteFolders, getAllFolders, getAllWallpapers, getWallpaper, importWEConfig, scanLibrary } from './library.service'
import { libraryMatcher, noteUnmatched, workshopIdOf, type Matcher } from './library-match'
import { buildOrder, findItem } from './playlist-order'
import { getWorkshopPath } from '../utils/paths'
import { writeJsonAtomic } from '../utils/fsync'
import { serialQueue } from '../utils/concurrency'
import { openStore } from '../utils/safeStore'
import { findWeAssetsDir } from './lwe-binary'
import { importWEConfigFile } from './config.service'
import { importWEAppRules } from './app-rules.service'
import { parseProjectText, readProjectJsonSync } from '../utils/projectJson'
import { t } from '../i18n'

const WE_FOLDER = '/common/wallpaper_engine/'

const restoreState = openStore<{ standIns?: string[] }>({ name: 'playlist-folders', defaults: {} })

export function installedWeConfig(): string | undefined {
  const assets = findWeAssetsDir()
  const file = assets && path.join(path.dirname(assets), 'config.json')
  return file && fs.existsSync(file) ? file : undefined
}

const readJson = (file: string): Record<string, unknown> | null => parseProjectText(fs.readFileSync(file, 'utf8'))

function readFile(file: string): ParsedPlaylistFile {
  const data = readJson(file)
  try {
    return parsePlaylistFile(data)
  } catch (err) {
    if (!(err instanceof PlaylistFileError)) throw err
    throw new Error(t(err.reason === 'newer' ? 'playlist.errNewer' : 'playlist.errNotPlaylistFile'), { cause: err })
  }
}

function resolveItems(playlist: IncomingPlaylist, match: Matcher, unmatched?: (item: IncomingItem) => void): PlaylistItem[] {
  const items = new Map<string, PlaylistItem>()
  for (const incoming of playlist.items) {
    const wallpaperId = match(incoming)
    if (!wallpaperId) {
      unmatched?.(incoming)
      continue
    }
    const { file: _file, ...values } = incoming
    if (!items.has(wallpaperId)) items.set(wallpaperId, { ...values, wallpaperId })
  }
  return [...items.values()]
}

function sameValues(a: object, b: object): boolean {
  const [left, right] = [a, b] as Record<string, unknown>[]
  return Object.keys({ ...left, ...right }).every((key) => isDeepStrictEqual(left[key], right[key]))
}

const titleOf = (incoming: IncomingPlaylist): string => incoming.title || t('playlist.unnamed')

function findCopy(existing: Playlist[], incoming: IncomingPlaylist, items: PlaylistItem[]): Playlist | undefined {
  return existing.find(
    (p) =>
      isNumberedCopy(p.title, titleOf(incoming)) &&
      sameValues(p.settings, incoming.settings) &&
      p.items.length === items.length &&
      p.items.every((item, i) => sameValues(item, items[i]))
  )
}

const emptyResult = (kind: PlaylistFileKind): PlaylistImportResult => ({
  kind,
  imported: [],
  skipped: 0,
  already: 0,
  missingIds: [],
  unmatched: 0,
  neverTitles: [],
  repeatTitles: []
})

export interface ConfigPlaylists {
  report: PlaylistImportResult
  idsByName: Map<string, string>
}

const itemKey = (item: IncomingItem): string | undefined => item.wallpaperId ?? item.file

function losesSlots({ settings, items }: IncomingPlaylist): boolean {
  if (activeDayNight(settings)) {
    const byDay = new Set(items.filter((item) => !isNightItem(item)).map(itemKey))
    return items.some((item) => isNightItem(item) && byDay.has(itemKey(item)))
  }
  if (!isScheduledMode(settings.mode)) return false
  return new Set(items.map(itemKey)).size < items.length
}

function createPlaylists({ kind, playlists }: ParsedPlaylistFile, skipCopies: boolean): ConfigPlaylists {
  const match = libraryMatcher(getAllWallpapers())
  const report = emptyResult(kind)
  const idsByName = new Map<string, string>()
  const standsFor = (name: string, id: string): void => {
    if (!idsByName.has(name)) idsByName.set(name, id)
  }

  for (const incoming of playlists) {
    const items = resolveItems(incoming, match, (item) => { noteUnmatched(item, report) })
    if (items.length === 0 && incoming.items.length > 0) {
      report.skipped++
      continue
    }
    const copy = skipCopies ? findCopy(getAllPlaylists(), incoming, items) : undefined
    if (copy) {
      report.already++
      standsFor(incoming.title, copy.id)
      continue
    }
    const playlist = addPlaylist(titleOf(incoming), incoming.settings, items)
    report.imported.push({ id: playlist.id, title: playlist.title, count: items.length })
    standsFor(incoming.title, playlist.id)
    if (incoming.neverChanges) report.neverTitles.push(playlist.title)
    if (losesSlots(incoming)) report.repeatTitles.push(playlist.title)
  }

  console.log(`[Playlist] Imported ${report.imported.length} of ${playlists.length} playlists (${kind})`)
  return { report, idsByName }
}

export function importPlaylistFile(file: string): PlaylistImportResult {
  return createPlaylists(readFile(file), false).report
}

export function importConfigPlaylists(configPath: string): ConfigPlaylists {
  const data = readJson(configPath)
  if (!isWeConfig(data)) return { report: emptyResult('wallpaper-engine'), idsByName: new Map() }
  return createPlaylists(parsePlaylistFile(data), true)
}

const OLD_BUILD_UNNAMED_FOLDER = 'Untitled Playlist'

interface StandIn {
  folder: WallpaperFolder
  playlist: IncomingPlaylist
}

function workshopIds(playlist: IncomingPlaylist): Set<string> {
  return new Set(playlist.items.map(workshopIdOf).filter((id) => id !== undefined))
}

// older versions saved playlists as unmarked folders, a scan may since have taken wallpapers out of them
function likeOldPlaylistFolders(configPath: string, folders: WallpaperFolder[]): StandIn[] {
  if (!fs.existsSync(configPath)) return []
  const data = readJson(configPath)
  if (!isWeConfig(data)) return []
  const realFolders = new Set(readWeFolders(data).map((f) => f.title))
  const playlists = parsePlaylistFile(data).playlists

  return folders.flatMap((folder) => {
    if (folder.parentId || realFolders.has(folder.title)) return []
    const [closest] = playlists
      .filter((p) => (p.title ? [p.title] : ['', OLD_BUILD_UNNAMED_FOLDER]).includes(folder.title))
      .map((playlist) => ({ playlist, ids: workshopIds(playlist) }))
      .filter(({ ids }) => folder.items.every((id) => ids.has(id)))
      .sort((a, b) => a.ids.size - b.ids.size)
    return closest ? [{ folder, playlist: closest.playlist }] : []
  })
}

// only folders that were there when this version first started can come from an older one
export function rememberPlaylistFolders(configPath: string): void {
  if (restoreState.get('standIns')) return
  try {
    restoreState.set('standIns', likeOldPlaylistFolders(configPath, getAllFolders()).map(({ folder }) => folder.id))
  } catch (err) {
    console.warn('[Playlist] Looking for folders made from playlists failed:', err)
  }
}

function restorableFolders(configPath: string): (StandIn & { items: PlaylistItem[] })[] {
  const remembered = new Set(restoreState.get('standIns'))
  if (remembered.size === 0) return []
  const folders = getAllFolders().filter((f) => remembered.has(f.id))
  if (folders.length === 0) return []
  const match = libraryMatcher(getAllWallpapers())

  return likeOldPlaylistFolders(configPath, folders).flatMap((standIn) => {
    const items = resolveItems(standIn.playlist, match)
    return items.length > 0 ? [{ ...standIn, items }] : []
  })
}

export function findFolderPlaylists(configPath: string): FolderPlaylist[] {
  const found = restorableFolders(configPath)
  const existing = found.length > 0 ? getAllPlaylists() : []
  return found.map(({ folder, playlist, items }) => ({
    folderId: folder.id,
    title: folder.title,
    count: items.length,
    exists: findCopy(existing, playlist, items) !== undefined
  }))
}

function importConfigContent(configPath: string, replaceable?: ReadonlySet<string>) {
  const { folders, missingIds, unmatched } = importWEConfig(configPath, replaceable)
  const { report, idsByName } = importConfigPlaylists(configPath)
  report.missingIds = [...new Set([...report.missingIds, ...missingIds])]
  report.unmatched += unmatched
  report.folders = folders
  return { folders, report, idsByName }
}

const configImports = serialQueue()

export const importWeConfig = (sourcePath: string) => configImports(() => importWholeConfig(sourcePath))

async function importWholeConfig(sourcePath: string) {
  if (!isWeConfig(readJson(sourcePath))) throw new Error(t('playlist.errNotWeSource'))
  const configPath = importWEConfigFile(sourcePath)
  // must run before the import adds anything: a scan drops from folders and playlists whatever it does not find
  await scanLibrary().catch((err: unknown) => { console.warn('[Playlist] Scan before the import failed:', err) })
  const { folders, report, idsByName } = importConfigContent(configPath)
  const appRules = importWEAppRules(configPath, idsByName)
  return { folders, playlists: report.imported.length, report, appRules, configPath }
}

export function restoreFolderPlaylists(configPath: string, removeFolders: boolean): FolderRestore {
  const replaced = restorableFolders(configPath).map(({ folder }) => folder.id)
  const { report, idsByName } = importConfigContent(configPath, new Set(replaced))
  // older versions had no playlist for these rules to load and skipped them
  importWEAppRules(configPath, idsByName, 'playlist')
  if (removeFolders) {
    deleteFolders(replaced)
    restoreState.set('standIns', restoreState.get('standIns')?.filter((id) => !replaced.includes(id)) ?? [])
  }
  const removed = removeFolders ? replaced.length : 0
  console.log(`[Playlist] Restored ${report.imported.length} playlists, removed ${removed} folders made from playlists`)
  return { removed, report }
}

async function exportOwn(playlist: Playlist, file: string): Promise<PlaylistExportResult> {
  if (fs.existsSync(file) && isWeConfig(readJson(file))) {
    throw new Error(t('playlist.errIsWeConfig', { path: file }))
  }
  const items = playlist.items.map((item) => ({ ...item, title: getWallpaper(item.wallpaperId)?.title }))
  await writeJsonAtomic(file, buildOwnFile([{ title: playlist.title, settings: playlist.settings, items }]), { trailingNewline: true })
  return { format: 'we-manager', path: file, title: playlist.title, leftOut: 0 }
}

function mainFile(folder: string, file: string | undefined): string {
  const name = file || readProjectJsonSync(folder)?.file || 'project.json'
  if (!name.endsWith('.json') || name === 'project.json') return name
  // packed scenes name their json in project.json, Wallpaper Engine lists the package
  const packed = name.replace(/\.json$/, '.pkg')
  return fs.existsSync(path.join(folder, packed)) ? packed : name
}

interface WePaths {
  workshop: string
  install: string | null
}

function weFile(wallpaper: WallpaperMeta, { workshop, install }: WePaths): string | null {
  if (!wallpaper.localPath) return null
  const file = mainFile(wallpaper.localPath, wallpaper.file)
  if (!fs.existsSync(path.join(wallpaper.localPath, file))) return null
  if (wallpaper.source === 'workshop') return `${workshop}/${wallpaper.id}/${file}`
  const full = path.join(wallpaper.localPath, file)
  if (!install || !/^[a-z]:/i.test(install)) return full
  const inside = full.indexOf(WE_FOLDER)
  return inside === -1 ? `Z:${full}` : `${install}/${full.slice(inside + WE_FOLDER.length)}`
}

function readWeTarget(file: string): Record<string, unknown> | null {
  if (!fs.existsSync(file)) return null
  const data = readJson(file)
  if (!isWeConfig(data)) throw new Error(t('playlist.errNotWeConfig', { path: file }))
  return data
}

function backUp(file: string): string {
  const backup = `${file}.backup-${new Date().toISOString().replace(/[:.]/g, '-')}`
  fs.copyFileSync(file, backup, fs.constants.COPYFILE_EXCL)
  return backup
}

async function exportToWe(playlist: Playlist, file: string): Promise<PlaylistExportResult> {
  const existing = readWeTarget(file)
  const config = existing ?? newWeConfig()
  const paths: WePaths = {
    workshop: weWorkshopDirectory(config) ?? getWorkshopPath().replace(/\/+$/, ''),
    install: weInstallDirectory(config)
  }
  // a day / night playlist takes both of its lists along, each in its order
  const whole = { ...playlist, settings: { ...playlist.settings, dayNight: undefined } }
  const order = playlist.settings.randomize ? playlist.items.map((i) => i.wallpaperId) : buildOrder(whole)
  const items: ExportItem[] = []
  for (const id of order) {
    const wallpaper = getWallpaper(id)
    const target = wallpaper && weFile(wallpaper, paths)
    if (!target) continue
    const item = findItem(playlist, id)
    items.push({ file: target, endMinute: item?.endMinute, night: item?.night })
  }
  if (items.length === 0) throw new Error(t('playlist.errNothingToExport'))

  const title = addToWeConfig(config, toWePlaylist(playlist.title, playlist.settings, items), sunPlace(playlist.settings))
  const target = existing ? fs.realpathSync(file) : file
  const backup = existing ? backUp(target) : undefined
  await writeJsonAtomic(target, config, { indent: '\t', trailingNewline: true })
  return { format: 'wallpaper-engine', path: file, title, leftOut: order.length - items.length, ...(backup && { backup }) }
}

export async function exportPlaylist(id: string, format: PlaylistFileKind, file: string): Promise<PlaylistExportResult> {
  const playlist = getPlaylist(id)
  if (!playlist) throw new Error(`Playlist ${id} does not exist`)
  return format === 'we-manager' ? exportOwn(playlist, file) : exportToWe(playlist, file)
}
