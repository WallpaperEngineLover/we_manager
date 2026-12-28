import * as fs from 'fs'
import * as path from 'path'
import type { WallpaperMeta } from '@shared/types'
import { OPTIMIZE_TEMP } from '@shared/video-tools'
import { getAllWallpapers, getDirSizeAsync, refreshVideoProbe, updateWallpaper } from './library.service'
import { getWallpapersInUse } from './display.service'
import { getVideoToolSettings } from './config.service'
import { fsyncPath, writeJsonAtomic } from '../utils/fsync'
import { readStrictJson } from '../utils/projectJson'
import { forgetVideoProbe } from '../utils/video'
import { t } from '../i18n'
import { isInsideDir } from '../utils/contained'
import { changedWithin } from './video-ffmpeg'
import { OptimizeError, state } from './video-job-state'
import { cancelOptimize } from './video-optimize'

// the editor runs the same optimizer in a process of its own, and its result may wait a while for an answer
const LEFTOVER_AGE_MS = 24 * 60 * 60 * 1000

function isBeingOptimized(root: string): boolean {
  const inside = (file: string): boolean => isInsideDir(root, file)
  return (!!state.job?.temp && inside(state.job.temp)) || (!!state.staged && path.resolve(state.staged.root) === root)
}

/** temp files of an encode that never got to clean up (crash, kill, power loss) */
export async function sweepOptimizeLeftovers(): Promise<void> {
  for (const w of getAllWallpapers()) {
    if (w.source === 'workshop' || w.type !== 'video' || !w.localPath || !w.file) continue
    const dir = path.dirname(path.resolve(w.localPath, w.file))
    const names = await fs.promises.readdir(dir).catch(() => [] as string[])
    for (const name of names.filter((n) => OPTIMIZE_TEMP.test(n))) {
      if (isBeingOptimized(path.resolve(w.localPath))) break
      const file = path.join(dir, name)
      if (await changedWithin(file, LEFTOVER_AGE_MS)) continue
      await fs.promises.rm(file, { force: true }).catch(() => undefined)
    }
  }
}

/** "name (original).mp4" next to the video, flushed to disk so a crash right after the swap cannot leave a broken copy */
async function copyOriginal(file: string): Promise<string> {
  const parsed = path.parse(file)
  let target = path.join(parsed.dir, `${parsed.name} (original)${parsed.ext}`)
  for (let n = 2; fs.existsSync(target); n++) {
    target = path.join(parsed.dir, `${parsed.name} (original ${n})${parsed.ext}`)
  }
  try {
    await fs.promises.copyFile(file, target, fs.constants.COPYFILE_EXCL)
    await fsyncPath(target)
    const [want, got] = await Promise.all([fs.promises.stat(file), fs.promises.stat(target)])
    if (want.size !== got.size) throw new Error(t('optimize.detailCopySize'))
    // a directory can't be flushed on every filesystem, the file itself already is
    await fsyncPath(parsed.dir).catch(() => undefined)
  } catch (err) {
    await fs.promises.rm(target, { force: true })
    throw new Error(t('optimize.errBackup', { detail: (err as Error).message }), { cause: err })
  }
  return target
}

export async function finishOptimize(id: string, keep: boolean): Promise<void> {
  if (state.finishing) {
    if (!keep) return
    throw new OptimizeError('busy', t('optimize.errBusy'))
  }
  state.finishing = true
  try {
    await finishStaged(id, keep)
  } finally {
    state.finishing = false
  }
}

async function finishStaged(id: string, keep: boolean): Promise<void> {
  const pending = state.staged
  if (!pending || pending.id !== id) {
    // discarding what is already gone is fine, the dialog does it again when it closes
    if (!keep) return
    throw new Error(t('optimize.errNoResult'))
  }
  if (!keep) {
    state.staged = null
    await fs.promises.rm(pending.temp, { force: true })
    return
  }
  if (getWallpapersInUse().has(id)) throw new OptimizeError('skip', t('optimize.errInUse'))
  const projectFile = path.join(pending.root, 'project.json')
  const renamed = pending.final !== pending.original
  const fileInProject = path.relative(pending.root, pending.final).split(path.sep).join('/')
  const readProject = async () => (await readStrictJson(projectFile)) as Record<string, unknown>
  // one that cannot be read stops this before anything is touched
  if (renamed) await readProject()
  // nothing is replaced until the copy is on disk, a failure here leaves the result staged and the video untouched
  const originalCopy = getVideoToolSettings().backupOriginal ? await copyOriginal(pending.original) : null

  const sameName = pending.final.toLowerCase() === pending.original.toLowerCase()
  let movedToFinal = false
  try {
    if (renamed) {
      await fs.promises.rename(pending.temp, pending.final)
      movedToFinal = true
      // read again, copying the original takes a while and the tags can have been edited meanwhile
      await writeJsonAtomic(projectFile, {
        ...(await readProject()),
        file: fileInProject
      })
      if (!sameName) {
        await fs.promises.rm(pending.original, { force: true }).catch((err: unknown) => {
          console.warn(`[VideoTools] Could not remove ${pending.original}:`, err)
        })
      }
    } else {
      await fs.promises.rename(pending.temp, pending.original)
    }
  } catch (err) {
    // the video is still the old one, so the encode stays staged and the copy made for it goes
    if (movedToFinal && !sameName) await fs.promises.rename(pending.final, pending.temp).catch(() => undefined)
    const replacedOriginal = movedToFinal && sameName
    if (originalCopy && !replacedOriginal) await fs.promises.rm(originalCopy, { force: true }).catch(() => undefined)
    if (!fs.existsSync(pending.temp)) state.staged = null
    throw err
  }
  state.staged = null

  forgetVideoProbe(pending.original)
  forgetVideoProbe(pending.final)
  const patch: Partial<WallpaperMeta> = {
    file: fileInProject,
    fileSize: await getDirSizeAsync(pending.root, true)
  }
  if (pending.cutApplied) {
    patch.videoSegments = undefined
    patch.videoStart = undefined
    patch.videoEnd = undefined
  }
  updateWallpaper(id, patch)
  refreshVideoProbe(id)
}

export function abandonOptimize(): void {
  cancelOptimize()
  if (!state.staged || state.finishing) return
  fs.rmSync(state.staged.temp, { force: true })
  state.staged = null
}

export function discardStagedOnExit(): void {
  if (state.job) {
    state.job.cancelled = true
    state.job.child?.kill('SIGKILL')
    for (const helper of state.job.helpers) helper.kill('SIGKILL')
    if (state.job.temp) {
      try {
        fs.rmSync(state.job.temp, { force: true })
      } catch {}
    }
  }
  if (!state.staged) return
  try {
    fs.rmSync(state.staged.temp, { force: true })
  } catch {}
  state.staged = null
}

export function hasStagedResult(): string | null {
  return state.staged?.id ?? null
}
