import * as fs from 'fs'
import * as path from 'path'
import { randomUUID } from 'crypto'
import {
  folderNameFor,
  NEW_PREVIEW_EXTENSIONS,
  kindOfFile,
  newProjectJson,
  titleFromFileName,
  type NewWallpaperDraft,
  type NewWallpaperFields,
  type NewWallpaperRequest,
  type NewWallpaperResult
} from '@shared/newWallpaper'
import { RATING_TAGS, formTextProblems, genresOf, ratingTag } from '@shared/workshop-publish'
import type { MessageKey } from '@shared/i18n'
import { errorText } from '@shared/ipcError'
import { getConfiguredBackupPath } from './config.service'
import { addExtraLibrary, isTooBroad } from './library-roots'
import { importLocalWallpaper } from './library.service'
import { captureLweScreenshot } from './lwe-launch'
import { pickedPreview, squarePreview, uprightImage, videoFrame, type UprightImage } from './new-wallpaper-preview'
import { ffprobeSource } from './video-ffmpeg'
import { isSteamManagedPath, probeFile } from './video-probe'
import { lweOptionsFor, type LaunchSettings } from './wallpaper.service'
import { MAX_TEXTURE_SIZE, imageScenePackage } from '../utils/imageScene'
import { isInsideDir } from '../utils/contained'
import { writeJsonAtomic } from '../utils/fsync'
import { getPreviewCachePath } from '../utils/paths'
import { dataHome } from '../utils/xdg'
import { t } from '../i18n'

interface Draft {
  token: string
  dir: string
  source: string
  image?: UprightImage
  preview: string | null
  previews: number
  previewing: Promise<unknown>
  pending: number
  discarded: boolean
  creating: boolean
}

const drafts = new Map<string, Draft>()
let swept: Promise<void> | null = null

const stagingRoot = (): string => path.join(getPreviewCachePath(), 'new-wallpaper')

export const defaultNewLibrary = (): string => path.join(dataHome(), 'we-manager', 'wallpapers')

function projectTarget({ image, source }: Draft): { type: 'video' | 'scene'; file: string } {
  if (image) return { type: 'scene', file: 'scene.json' }
  return { type: 'video', file: path.basename(source).replace(/^\.+/, '') || 'video.mp4' }
}

// the engine refuses a symlink that leaves the wallpaper folder; another filesystem means a copy
async function linkOrCopy(from: string, to: string): Promise<void> {
  try {
    await fs.promises.link(await fs.promises.realpath(from), to)
  } catch {
    await fs.promises.copyFile(from, to, fs.constants.COPYFILE_FICLONE)
  }
}

async function writeProject(dir: string, draft: Draft, fields: NewWallpaperFields, preview: string, link = false): Promise<void> {
  await fs.promises.mkdir(dir, { recursive: true })
  const target = projectTarget(draft)
  // first: the sweep at the next start knows an interrupted folder by it
  const project = newProjectJson({ ...fields, ...target, preview })
  await writeJsonAtomic(path.join(dir, 'project.json'), project, { indent: '\t', trailingNewline: true })
  if (draft.image) {
    const bytes = await fs.promises.readFile(draft.image.file)
    await fs.promises.writeFile(path.join(dir, 'scene.pkg'), imageScenePackage(draft.image.header, bytes))
  } else if (link) {
    await linkOrCopy(draft.source, path.join(dir, target.file))
  } else {
    await fs.promises.copyFile(draft.source, path.join(dir, target.file), fs.constants.COPYFILE_FICLONE)
  }
}

function removeIfDone(draft: Draft): void {
  if (!draft.discarded || draft.pending > 0) return
  drafts.delete(draft.token)
  fs.rmSync(draft.dir, { recursive: true, force: true })
}

async function withDraft<T>(token: string, work: (draft: Draft) => Promise<T>): Promise<T> {
  const draft = drafts.get(token)
  if (!draft || draft.discarded) throw new Error(t('create.errGone'))
  draft.pending++
  try {
    return await work(draft)
  } finally {
    draft.pending--
    removeIfDone(draft)
  }
}

export function discardDraft(token: string): void {
  const draft = drafts.get(token)
  if (!draft) return
  draft.discarded = true
  removeIfDone(draft)
}

// one at a time: a preview that finishes after a newer one must not delete the newer one's file
function setPreview(draft: Draft, make: (name: string) => Promise<string>): Promise<string> {
  const next = draft.previewing.then(async () => {
    const file = await make(`preview-${++draft.previews}`)
    if (draft.preview && draft.preview !== file) await fs.promises.rm(draft.preview, { force: true })
    draft.preview = file
    return file
  })
  draft.previewing = next.catch(() => {})
  return next
}

function squareFrom(draft: Draft, picture: string): Promise<string> {
  return setPreview(draft, async (name) => {
    const out = path.join(draft.dir, `${name}.jpg`)
    await squarePreview(picture, out)
    return out
  })
}

type Facts = Pick<NewWallpaperDraft, 'width' | 'height'>

async function readImage(draft: Draft): Promise<Facts> {
  const image = await uprightImage(draft.source, draft.dir)
  const { width, height } = image.header
  if (width < 1 || height < 1 || width > MAX_TEXTURE_SIZE || height > MAX_TEXTURE_SIZE) {
    throw new Error(t('create.errImageSize', { max: MAX_TEXTURE_SIZE }))
  }
  draft.image = image
  await squareFrom(draft, image.file)
  return { width, height }
}

async function readVideo(draft: Draft): Promise<Facts> {
  if (!ffprobeSource()) return {}
  const { width, height, duration } = await probeFile(draft.source)
  const frame = path.join(draft.dir, 'frame.png')
  try {
    await videoFrame(draft.source, Math.min(duration / 3, 5), frame)
    await squareFrom(draft, frame)
  } catch (err) {
    console.warn(`[NewWallpaper] No preview frame from ${draft.source}:`, err)
  }
  return { width, height }
}

export async function draftWallpaper(source: string): Promise<NewWallpaperDraft> {
  if (!path.isAbsolute(source)) throw new Error(t('create.errType'))
  const file = path.resolve(source)
  const kind = kindOfFile(file)
  if (!kind) throw new Error(t('create.errType'))
  const stat = await fs.promises.stat(file)
  if (!stat.isFile()) throw new Error(t('create.errType'))

  swept ??= fs.promises.rm(stagingRoot(), { recursive: true, force: true }).catch((err: unknown) => {
    console.warn('[NewWallpaper] Could not remove old drafts:', err)
  })
  await swept
  const token = randomUUID()
  const draft: Draft = { token, dir: path.join(stagingRoot(), token), source: file, preview: null, previews: 0, previewing: Promise.resolve(), pending: 0, discarded: false, creating: false }
  await fs.promises.mkdir(draft.dir, { recursive: true })
  drafts.set(token, draft)
  try {
    const facts = await withDraft(token, kind === 'image' ? readImage : readVideo)
    return {
      token,
      fileName: path.basename(file),
      kind,
      suggestedTitle: titleFromFileName(path.basename(file)),
      size: stat.size,
      ...facts,
      preview: draft.preview,
      defaultLibrary: defaultNewLibrary()
    }
  } catch (err) {
    discardDraft(token)
    throw err
  }
}

export function capturePreview(token: string): Promise<string> {
  return withDraft(token, async (draft) => {
    const dir = path.join(draft.dir, 'capture')
    await fs.promises.rm(dir, { recursive: true, force: true })
    const fields = { title: 'capture', description: '', rating: RATING_TAGS[0], genres: [], schemeColor: '#000000' }
    await writeProject(dir, draft, fields, 'preview.jpg', true)
    const shot = path.join(draft.dir, 'capture.png')
    try {
      const staged: LaunchSettings = { ...projectTarget(draft), localPath: dir }
      await captureLweScreenshot(dir, await lweOptionsFor(staged), shot)
    } finally {
      await fs.promises.rm(dir, { recursive: true, force: true })
    }
    return squareFrom(draft, shot)
  })
}

export function choosePreview(token: string, picture: string): Promise<string> {
  return withDraft(token, (draft) => {
    if (!NEW_PREVIEW_EXTENSIONS.includes(path.extname(picture).toLowerCase())) throw new Error(t('create.errPreviewType'))
    return setPreview(draft, (name) => pickedPreview(picture, draft.dir, name))
  })
}

function libraryProblem(root: string): MessageKey | null {
  if (isTooBroad(root)) return 'create.errLibrary'
  if (isSteamManagedPath(root)) return 'create.errLibrarySteam'
  const backup = getConfiguredBackupPath()
  return backup && isInsideDir(backup, root, true) ? 'create.errLibraryBackup' : null
}

function fieldsOf(request: NewWallpaperRequest): NewWallpaperFields {
  return {
    title: request.title.trim(),
    description: request.description,
    rating: ratingTag(request.rating) || RATING_TAGS[0],
    genres: genresOf({ tags: request.genres }),
    schemeColor: request.schemeColor
  }
}

/** built under a dot name, which the scan and the watcher skip, and renamed once complete */
async function buildFolder(root: string, draft: Draft, fields: NewWallpaperFields): Promise<string> {
  if (!draft.preview) throw new Error(t('create.errNoPreview'))
  const preview = `preview${path.extname(draft.preview)}`
  const name = folderNameFor(fields.title, Date.now())
  const partial = path.join(root, `.${name}.partial`)
  const folder = path.join(root, name)
  try {
    await writeProject(partial, draft, fields, preview)
    await fs.promises.copyFile(draft.preview, path.join(partial, preview))
    await fs.promises.rename(partial, folder)
  } catch (err) {
    await fs.promises.rm(partial, { recursive: true, force: true })
    throw err
  }
  return folder
}

async function create(draft: Draft, request: NewWallpaperRequest): Promise<NewWallpaperResult> {
  const fields = fieldsOf(request)
  const textProblem = formTextProblems(fields.title, fields.description)[0]
  if (textProblem) return { ok: false, error: t(`publish.problem.${textProblem.code}` as MessageKey) }
  if (!path.isAbsolute(request.libraryPath)) return { ok: false, error: t('create.errLibrary') }
  const root = path.resolve(request.libraryPath)
  const problem = libraryProblem(root)
  if (problem) return { ok: false, error: t(problem) }

  await fs.promises.mkdir(root, { recursive: true })
  const folder = await buildFolder(root, draft, fields)
  let taken = false
  try {
    taken = !!(await importLocalWallpaper(folder))
    // only a library that really got a wallpaper is kept in the settings
    if (taken) addExtraLibrary(root, root === defaultNewLibrary() ? t('create.libraryName') : path.basename(root))
  } finally {
    // left behind, a scan would list it next to the next try
    if (!taken) await fs.promises.rm(folder, { recursive: true, force: true })
  }
  return taken ? { ok: true, folder } : { ok: false, error: t('create.errImport') }
}

export async function createWallpaper(request: NewWallpaperRequest): Promise<NewWallpaperResult> {
  try {
    return await withDraft(request.token, async (draft) => {
      // a second click must not make a second copy
      if (draft.creating) return { ok: false, error: t('create.errBusy') }
      draft.creating = true
      try {
        const result = await create(draft, request)
        if (result.ok) draft.discarded = true
        return result
      } finally {
        draft.creating = false
      }
    })
  } catch (err) {
    return { ok: false, error: errorText(err) }
  }
}
