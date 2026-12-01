import * as fs from 'fs'
import * as path from 'path'
import {
  VISIBILITY_VALUE,
  draftFrom,
  isBlocking,
  isGenreName,
  problemsFor,
  ratingTag,
  tagsFor,
  CHANGE_NOTE_MAX,
  DESCRIPTION_MAX,
  TITLE_MAX,
  type PublishFolderFacts,
  type PublishInspection,
  type PublishProgress,
  type PublishRequest,
  type PublishResult
} from '@shared/workshop-publish'
import { canonicalResolutionTag } from '@shared/resolutions'
import { featureTagsOf, type WallpaperFiles } from '@shared/workshop-features'
import { isDir, listFilesWithSizes } from '../utils/fsutil'
import { writeJsonAtomic } from '../utils/fsync'
import { listPkgEntries, readPkgEntries, readPkgEntry } from '../utils/pkg'
import { stampScriptIds } from '@shared/workshop-script-id'
import { parseProjectText } from '../utils/projectJson'
import { english, type MessageKey, type Translator } from '@shared/i18n'

export type { PublishInspection, PublishRequest, PublishResult }

 interface WorkshopUploader {
  createItem(): Promise<{ itemId: bigint; needsToAcceptAgreement: boolean }>
  updateItem(
    itemId: bigint,
    onProgress: (progress: PublishProgress) => void,
    details: {
      title: string
      description: string
      changeNote: string
      previewPath: string
      contentPath: string
      tags: string[]
      visibility: number
    }
  ): Promise<{ itemId: bigint; needsToAcceptAgreement: boolean }>
}

export interface PublishDeps {
  uploader: WorkshopUploader
  itemOwner?(itemId: bigint): Promise<'own' | 'other' | 'gone' | null>
  probeVideo(file: string): Promise<{ width: number; height: number } | null>
  text?: Translator
}

async function listFiles(root: string): Promise<{ files: string[]; sizes: Record<string, number> }> {
  const found = await listFilesWithSizes(root, { slashes: true })
  const sizes: Record<string, number> = {}
  for (const { relPath, size } of found) sizes[relPath] = size
  return { files: found.map((f) => f.relPath).sort(), sizes }
}

function sceneSize(json: Buffer | null): { width?: number; height?: number } {
  if (!json) return {}
  const scene = parseProjectText(json.toString('utf8'))
  const projection = (scene?.general as Record<string, unknown> | undefined)?.orthogonalprojection as
    | Record<string, unknown>
    | undefined
  const width = Number(projection?.width)
  const height = Number(projection?.height)
  return width > 0 && height > 0 ? { width, height } : {}
}

async function sizeOf(folder: string, project: Record<string, unknown> | null, deps: PublishDeps) {
  const file = typeof project?.file === 'string' ? project.file : ''
  const type = typeof project?.type === 'string' ? project.type.toLowerCase() : ''
  if (!file || path.isAbsolute(file) || file.split(/[\\/]/).includes('..')) return {}
  const target = path.join(folder, file)
  if (type === 'video') {
    const probe = await deps.probeVideo(target).catch(() => null)
    return probe ? { width: probe.width, height: probe.height } : {}
  }
  if (type === 'scene') {
    const loose = await fs.promises.readFile(target).catch(() => null)
    if (loose) return sceneSize(loose)
    return sceneSize(await readPkgEntry(path.join(folder, 'scene.pkg'), file))
  }
  return {}
}

async function wallpaperFiles(folder: string, files: string[], packaged: string[]): Promise<WallpaperFiles> {
  const cache = new Map<string, string | null>()
  const names = [...new Set([...files, ...packaged])]
  const wanted = names.filter((name) => name.endsWith('.json') && !files.includes(name)).slice(0, 2000)
  const packagedBytes = wanted.length > 0 ? await readPkgEntries(path.join(folder, 'scene.pkg'), wanted) : new Map<string, Buffer>()
  for (const name of wanted) cache.set(name, packagedBytes.get(name)?.toString('utf8') ?? null)
  for (const name of files.filter((entry) => entry.endsWith('.json')).slice(0, 2000)) {
    cache.set(name, await fs.promises.readFile(path.join(folder, name), 'utf8').catch(() => null))
  }
  return { read: (name) => cache.get(name) ?? null, names: () => names }
}

export async function inspectPublishFolder(folder: string, deps: PublishDeps): Promise<PublishInspection> {
  const resolved = path.resolve(folder)
  if (!(await isDir(resolved))) {
    const draft = draftFrom({ project: null, files: [], sizes: {}, insideWorkshopContent: false })
    return {
      folder: resolved,
      draft,
      tags: [],
      problems: [{ code: 'no-folder', message: 'This is not a folder.', level: 'error' }],
      canPublish: false
    }
  }
  const real = await fs.promises.realpath(resolved)
  const { files, sizes } = await listFiles(real)
  const raw = await fs.promises.readFile(path.join(real, 'project.json'), 'utf8').catch(() => null)
  const project = raw === null ? null : parseProjectText(raw)
  const workshopId = typeof project?.workshopid === 'string' && /^\d+$/.test(project.workshopid) ? project.workshopid : undefined
  const [idOwner, packaged] = await Promise.all([
    workshopId && deps.itemOwner ? deps.itemOwner(BigInt(workshopId)).catch(() => null) : null,
    files.includes('scene.pkg') ? listPkgEntries(path.join(real, 'scene.pkg')) : []
  ])
  const featureFile = typeof project?.file === 'string' ? project.file : 'scene.json'
  const [size, features] = await Promise.all([
    sizeOf(real, project, deps),
    project ? wallpaperFiles(real, files, packaged).then((found) => featureTagsOf(project, found, featureFile)) : []
  ])
  const facts: PublishFolderFacts = {
    project,
    idOwner,
    files,
    packaged,
    sizes,
    ...size,
    features,
    insideWorkshopContent: /(^|[\\/])steamapps[\\/]workshop[\\/]content[\\/]/.test(real + path.sep)
  }
  const draft = draftFrom(facts)
  const problems = problemsFor(facts, draft)
  return {
    folder: real,
    draft,
    tags: tagsFor(draft),
    problems,
    canPublish: !problems.some(isBlocking),
    idOwner
  }
}

async function readStrictJson(file: string): Promise<unknown> {
  return JSON.parse((await fs.promises.readFile(file, 'utf8')).replace(/^\uFEFF/, ''))
}

function writeJsonTabbed(file: string, value: unknown): Promise<void> {
  return writeJsonAtomic(file, value, { indent: '\t', trailingNewline: true, tmpSuffix: '.partial', fsync: false })
}

/**
 * The original writes the item's own id into every script of an asset item before the upload (`sub_14013EDF0`): the id is known by now
 * (an item is created first and filled afterwards). assets.json and script.json are rewritten only when they parse strictly and a script changed.
 */
async function stampAssetScripts(folder: string, itemId: bigint): Promise<void> {
  const project = (await readStrictJson(path.join(folder, 'project.json'))) as Record<string, unknown>
  const file = typeof project.file === 'string' ? project.file : ''
  if (!/^(assets|script)\.json$/i.test(file)) return
  const target = path.join(folder, file)
  const parsed = await readStrictJson(target)
  if (stampScriptIds(parsed, String(itemId))) await writeJsonTabbed(target, parsed)
}

/** project.json is rewritten only when it parses strictly, the other spellings are left as the author wrote them */
async function rememberItemId(folder: string, itemId: bigint): Promise<void> {
  const file = path.join(folder, 'project.json')
  let project: Record<string, unknown>
  try {
    project = (await readStrictJson(file)) as Record<string, unknown>
  } catch {
    return
  }
  project.workshopid = String(itemId)
  project.workshopurl = `steam://url/CommunityFilePage/${itemId}`
  await writeJsonTabbed(file, project)
}

function clean(list: string[]): string[] {
  const out: string[] = []
  for (const tag of list) {
    const name = tag.trim()
    if (isGenreName(name) && !out.some((seen) => seen.toLowerCase() === name.toLowerCase())) out.push(name)
  }
  return out
}

export async function publishFolder(
  request: PublishRequest,
  deps: PublishDeps,
  onProgress: (progress: PublishProgress) => void = () => {}
): Promise<PublishResult> {
  // what the window showed is not trusted: the folder is looked at again
  const text = deps.text ?? english
  const inspection = await inspectPublishFolder(request.folder, deps)
  if (!inspection.canPublish) {
    const first = inspection.problems.find(isBlocking)
    return { ok: false, error: first ? text(`publish.problem.${first.code}` as MessageKey, first.params) : text('publish.cannot') }
  }
  const draft = inspection.draft
  const title = request.title.trim() || draft.title
  const details = {
    title,
    description: request.description,
    changeNote: request.changeNote.slice(0, CHANGE_NOTE_MAX),
    previewPath: path.join(inspection.folder, draft.preview),
    contentPath: inspection.folder,
    tags: tagsFor({
      type: draft.type,
      // only WE's own rating and resolution tags go to Steam, anything else the window sent falls back to the folder's
      rating: ratingTag(request.rating) || draft.rating,
      // an asset has no resolution
      resolution: draft.type === 'Asset' ? '' : canonicalResolutionTag(request.resolution) || draft.resolution,
      genres: clean(request.genres),
      features: draft.features
    }),
    visibility: VISIBILITY_VALUE[request.visibility] ?? VISIBILITY_VALUE.private
  }
  if (!title) return { ok: false, error: text('publish.problem.no-title') }
  if (Buffer.byteLength(title) > TITLE_MAX) return { ok: false, error: text('publish.problem.title-long') }
  if (Buffer.byteLength(request.description) > DESCRIPTION_MAX) return { ok: false, error: text('publish.problem.description-long') }

  let itemId: bigint
  let needsAgreement = false
  try {
    // an exported copy of somebody else's wallpaper still carries their id, updating that item is not ours to do
    const owner = inspection.idOwner
    if (draft.workshopId && owner !== 'other' && owner !== 'gone') {
      itemId = BigInt(draft.workshopId)
    } else {
      const created = await deps.uploader.createItem()
      itemId = created.itemId
      needsAgreement = created.needsToAcceptAgreement
      // a failed upload then updates this item on the next try instead of making another empty one
      await rememberItemId(inspection.folder, itemId).catch(() => undefined)
    }
  } catch (err) {
    return { ok: false, error: (err as Error).message }
  }

  if (draft.type === 'Asset') await stampAssetScripts(inspection.folder, itemId).catch(() => undefined)
  try {
    const updated = await deps.uploader.updateItem(itemId, onProgress, details)
    needsAgreement = needsAgreement || updated.needsToAcceptAgreement
  } catch (err) {
    return { ok: false, itemId: String(itemId), error: (err as Error).message }
  }
  await rememberItemId(inspection.folder, itemId).catch(() => undefined)
  return { ok: true, itemId: String(itemId), needsAgreement }
}
