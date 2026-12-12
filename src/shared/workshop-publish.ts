import { ALL_RESOLUTION_TAGS, canonicalResolutionTag } from './resolutions'

export type PublishVisibility = 'public' | 'friends' | 'private' | 'unlisted'

export const VISIBILITY_VALUE: Record<PublishVisibility, number> = {
  public: 0,
  friends: 1,
  private: 2,
  unlisted: 3
}

export const TYPE_TAGS = ['Scene', 'Video', 'Web', 'Application', 'Asset'] as const
export const RATING_TAGS = ['Everyone', 'Questionable', 'Mature'] as const

/** the Workshop's own limits of ISteamUGC (title 128 bytes, description 8000, change note 8000) */
export const TITLE_MAX = 128
export const DESCRIPTION_MAX = 8000
export const CHANGE_NOTE_MAX = 8000

/** what WE's own editor refuses for a video file (validateVideoFile) */
export const VIDEO_SIZE_LIMIT = 4 * 1024 ** 3
/** ISteamUGC: preview pictures have to be under 1 MB */
export const PREVIEW_LIMIT = 1024 * 1024

export interface PublishFolderFacts {
  project: Record<string, unknown> | null
  files: string[]
  packaged?: string[]
  sizes: Record<string, number>
  width?: number
  height?: number
  idOwner?: 'own' | 'other' | 'gone' | null
  insideWorkshopContent: boolean
  features?: string[]
}

export interface PublishDraft {
  title: string
  description: string
  type: string
  rating: string
  genres: string[]
  resolution: string
  features: string[]
  workshopId?: string
  file: string
  preview: string
  totalSize: number
}

export interface PublishProblem {
  code: string
  message: string
  params?: Record<string, string>
  level: 'error' | 'warning'
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

/**
 * An asset item (layers or a script other people build into their wallpapers): project.json has `category: "Asset"` and no `type`, its file is
 * `assets.json` (objects, the files they use under `contents/`) or `script.json`.
 */
function isAssetProject(project: Record<string, unknown> | null | undefined): boolean {
  return text(project?.category).toLowerCase() === 'asset'
}

/** project.json's type in the Workshop's spelling ("scene" and "Scene" both exist in the wild) */
export function typeTag(type: unknown): string {
  const lower = text(type).toLowerCase()
  return TYPE_TAGS.find((tag) => tag.toLowerCase() === lower) ?? ''
}

export function ratingTag(rating: unknown): string {
  const lower = text(rating).toLowerCase()
  return RATING_TAGS.find((tag) => tag.toLowerCase() === lower) ?? ''
}

/**
 * The resolution tag for a wallpaper's size. Only the sizes WE's own list has are named, anything else is "Other resolution"
 * (the author may change it); a portrait size has the "Portrait" prefix, a wider than 21:9 one the Ultrawide / Dual ones.
 */
export function resolutionTagFor(width: number | undefined, height: number | undefined): string {
  if (!width || !height || width <= 0 || height <= 0) return 'Dynamic resolution'
  const size = `${width} x ${height}`
  const named = ALL_RESOLUTION_TAGS.find((tag) => tag === size || tag.endsWith(` ${size}`))
  if (named) return named
  return 'Other resolution'
}

export function isGenreName(name: string): boolean {
  return !!name && !name.includes(',') && !typeTag(name) && !ratingTag(name) && !canonicalResolutionTag(name) && name !== 'Workshop'
}

export function genresOf(project: Record<string, unknown> | null): string[] {
  const tags = project?.tags
  if (!Array.isArray(tags)) return []
  const out: string[] = []
  for (const tag of tags) {
    const name = text(tag).trim()
    if (!isGenreName(name)) continue
    if (!out.some((seen) => seen.toLowerCase() === name.toLowerCase())) out.push(name)
  }
  return out
}

export function draftFrom(facts: PublishFolderFacts): PublishDraft {
  const project = facts.project ?? {}
  const workshopId = text(project.workshopid) || undefined
  const asset = isAssetProject(facts.project)
  return {
    title: text(project.title).trim(),
    description: text(project.description),
    type: asset ? 'Asset' : typeTag(project.type),
    rating: ratingTag(project.contentrating) || 'Everyone',
    genres: genresOf(facts.project),
    resolution: asset ? '' : resolutionTagFor(facts.width, facts.height),
    features: asset ? [] : (facts.features ?? []),
    workshopId: workshopId && /^\d+$/.test(workshopId) ? workshopId : undefined,
    file: text(project.file),
    preview: text(project.preview),
    totalSize: Object.values(facts.sizes).reduce((sum, size) => sum + size, 0)
  }
}

export function tagsFor(
  draft: Pick<PublishDraft, 'type' | 'rating' | 'resolution' | 'genres'> & Partial<Pick<PublishDraft, 'features'>>
): string[] {
  const out: string[] = []
  for (const tag of [draft.type, draft.rating, draft.resolution, ...(draft.features ?? []), ...draft.genres]) {
    const name = tag.trim()
    if (name && !out.some((seen) => seen.toLowerCase() === name.toLowerCase())) out.push(name)
  }
  return out
}

const safeRelative = (name: string): boolean =>
  name !== '' && !name.startsWith('/') && !name.includes('\\') && !name.split('/').includes('..')

const issue = (level: PublishProblem['level'], code: string, message: string, params?: Record<string, string>): PublishProblem => ({
  code,
  message,
  params,
  level
})
const error = (code: string, message: string, params?: Record<string, string>): PublishProblem => issue('error', code, message, params)
const warn = (code: string, message: string, params?: Record<string, string>): PublishProblem => issue('warning', code, message, params)

const compact = (list: (PublishProblem | false | undefined)[]): PublishProblem[] => list.filter((p): p is PublishProblem => !!p)
const byteLength = (value: string): number => new TextEncoder().encode(value).length

/** the title and description are edited in the publish window, so these are judged on what the form holds and do not block by themselves */
export const FORM_TEXT_CODES: ReadonlySet<string> = new Set(['no-title', 'title-long', 'description-long'])

export function formTextProblems(title: string, description: string): PublishProblem[] {
  const trimmed = title.trim()
  return compact([
    !trimmed && error('no-title', 'The wallpaper has no title.'),
    byteLength(trimmed) > TITLE_MAX && error('title-long', `The title is longer than ${TITLE_MAX} bytes.`),
    byteLength(description) > DESCRIPTION_MAX &&
      error('description-long', `The description is longer than ${DESCRIPTION_MAX} bytes.`)
  ])
}

export const isBlocking = (problem: PublishProblem): boolean => problem.level === 'error' && !FORM_TEXT_CODES.has(problem.code)

function textProblems(draft: PublishDraft): PublishProblem[] {
  return compact([
    ...formTextProblems(draft.title, draft.description),
    !draft.type && error('no-type', 'project.json has no known type (scene, video, web or application).')
  ])
}

function assetProblems(facts: PublishFolderFacts, draft: PublishDraft): PublishProblem[] {
  if (draft.type !== 'Asset') return []
  return compact([
    draft.file !== 'assets.json' && draft.file !== 'script.json' && error('asset-file', 'An asset item names assets.json or script.json as its file.'),
    draft.file === 'assets.json' &&
      !facts.files.some((name) => name.startsWith('contents/')) &&
      warn('asset-no-contents', 'The asset has no files below contents/, it only works when the layers use nothing of their own.')
  ])
}

function wallpaperFileProblem(facts: PublishFolderFacts, draft: PublishDraft): PublishProblem | undefined {
  if (!draft.file || !safeRelative(draft.file)) return error('no-file', 'project.json names no wallpaper file inside the folder.')
  if (!facts.files.includes(draft.file) && !facts.packaged?.includes(draft.file)) {
    return error('file-missing', `The wallpaper file "${draft.file}" is not in the folder.`, { file: draft.file })
  }
  if (draft.type === 'Video' && (facts.sizes[draft.file] ?? 0) > VIDEO_SIZE_LIMIT) {
    return error('video-large', 'The video is larger than 4 GB, which Wallpaper Engine refuses.')
  }
}

function previewProblem(facts: PublishFolderFacts, draft: PublishDraft): PublishProblem | undefined {
  if (!draft.preview || !safeRelative(draft.preview)) return error('no-preview', 'project.json names no preview picture inside the folder.')
  if (!facts.files.includes(draft.preview)) {
    return error('preview-missing', `The preview "${draft.preview}" is not in the folder.`, { file: draft.preview })
  }
  if ((facts.sizes[draft.preview] ?? 0) > PREVIEW_LIMIT) {
    return error('preview-large', 'The preview picture is larger than 1 MB, which Steam refuses.')
  }
}

function earlierItemProblem(facts: PublishFolderFacts, draft: PublishDraft): PublishProblem | undefined {
  const id = draft.workshopId
  if (!id) return undefined
  const params = { id }
  if (facts.idOwner === 'other') {
    return warn('foreign-id', `This folder comes from somebody else's Workshop item (${id}). Publish it only with their permission, a new item is made.`, params)
  }
  if (facts.idOwner === 'gone') {
    return warn('gone-id', `The item ${id} named in this folder is not on the Workshop any more, a new item is made.`, params)
  }
  return warn('has-id', `This folder says it was published before (item ${id}). If that item is yours the upload updates it, otherwise a new item is made.`, params)
}

/** the original editor's publish check: an item this size with the Web tag is refused when it holds one of these files */
const BIG_WEB_BYTES = 0xb172d0b0
const WEB_BANNED_EXTENSIONS = ['.com', '.bat', '.zip', '.7z', '.rar', '.exe']

/** application wallpapers are never published; a web wallpaper of about 2.97 GB or more is refused when it carries programs or archives */
function applicationProblem(facts: PublishFolderFacts, draft: PublishDraft): PublishProblem | undefined {
  const tags = Array.isArray(facts.project?.tags) ? facts.project.tags.map((tag) => text(tag).toLowerCase()) : []
  const application = draft.type === 'Application' || tags.includes('application')
  const bigWeb =
    draft.type === 'Web' &&
    draft.totalSize >= BIG_WEB_BYTES &&
    facts.files.some((name) => WEB_BANNED_EXTENSIONS.some((extension) => name.toLowerCase().endsWith(extension)))
  if (!application && !bigWeb) return undefined
  return error('application', 'You cannot publish application wallpapers to the Workshop. You can still use them locally without publishing.')
}

function folderProblems(facts: PublishFolderFacts, draft: PublishDraft): PublishProblem[] {
  return compact([
    draft.type === 'Scene' &&
      !facts.files.some((name) => name.toLowerCase().endsWith('.pkg')) &&
      warn('no-package', 'A scene is usually published as a scene.pkg, this folder has none.'),
    facts.insideWorkshopContent &&
      error('inside-workshop', 'The folder is part of Steam\'s Workshop downloads, which belong to somebody else. Export a copy first.'),
    earlierItemProblem(facts, draft),
    facts.files.some((name) => name.split('/').some((part) => part.startsWith('.'))) &&
      warn('hidden-files', 'The folder has hidden files, they are uploaded with everything else.'),
    draft.genres.length === 0 && warn('no-genre', 'No genre tag is set, the item will be listed without a genre.')
  ])
}

export function problemsFor(facts: PublishFolderFacts, draft: PublishDraft): PublishProblem[] {
  if (!facts.project) return [error('no-project', 'The folder has no readable project.json.')]
  return compact([
    ...textProblems(draft),
    applicationProblem(facts, draft),
    ...assetProblems(facts, draft),
    wallpaperFileProblem(facts, draft),
    previewProblem(facts, draft),
    ...folderProblems(facts, draft)
  ])
}

export interface PublishInspection {
  folder: string
  draft: PublishDraft
  tags: string[]
  problems: PublishProblem[]
  canPublish: boolean
  idOwner?: 'own' | 'other' | 'gone' | null
}

export interface PublishRequest {
  folder: string
  title: string
  description: string
  genres: string[]
  rating: string
  resolution: string
  visibility: PublishVisibility
  changeNote: string
}

export interface PublishResult {
  ok: boolean
  itemId?: string
  /** Steam wants the Workshop agreement accepted before the item can be seen */
  needsAgreement?: boolean
  error?: string
}

 type PublishStage = 'preparing' | 'content' | 'preview' | 'committing'

export interface PublishProgress {
  stage: PublishStage
  done: number
  total: number
}

export function stageOfStatus(status: number): PublishStage {
  if (status === 3) return 'content'
  if (status === 4) return 'preview'
  if (status === 5) return 'committing'
  return 'preparing'
}

export function percentOf(progress: PublishProgress): number {
  const fraction = progress.total > 0 ? Math.min(1, progress.done / progress.total) : 0
  switch (progress.stage) {
    case 'preparing':
      return Math.round(fraction * 5)
    case 'content':
      return Math.round(5 + fraction * 90)
    case 'preview':
      return Math.round(95 + fraction * 3)
    default:
      return 99
  }
}
