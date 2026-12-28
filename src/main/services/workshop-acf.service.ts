import * as fs from 'fs'
import * as path from 'path'
import { WE_APP_ID } from '@shared/constants'
import type { StaleAcfClearResult, StaleAcfReport } from '@shared/types'
import { getSteamIdentity } from './config.service'
import { getSubscribedItems, isSteamClientRunning, isSteamRunning } from './steam.service'
import { getWallpaper } from './library.service'
import { writeFileAtomic } from '../utils/fsync'
import { isWorkshopId } from '../utils/localLibrary'
import { getWorkshopPath } from '../utils/paths'
import { listedItemIds, parseAcf, removeItemEntries } from '../utils/steamAcf'

const BACKUPS_KEPT = 3

let lastCheck: { file: string; ids: string[] } | null = null

export function acfPathFor(workshopPath: string): string | null {
  const resolved = path.resolve(workshopPath)
  const workshopDir = path.dirname(path.dirname(resolved))
  if (path.basename(resolved) !== String(WE_APP_ID) || path.basename(workshopDir) !== 'workshop') return null
  return path.join(workshopDir, `appworkshop_${WE_APP_ID}.acf`)
}

async function folderIds(contentDir: string): Promise<Set<string>> {
  const entries = await fs.promises.readdir(contentDir, { withFileTypes: true })
  return new Set(entries.filter((e) => isWorkshopId(e.name)).map((e) => e.name))
}

function report(partial: Partial<StaleAcfReport> & Pick<StaleAcfReport, 'status'>): StaleAcfReport {
  return { file: '', listed: 0, stale: [], error: null, ...partial }
}

export async function checkStaleAcf(): Promise<StaleAcfReport> {
  lastCheck = null
  const file = acfPathFor(getWorkshopPath())
  if (!file) return report({ status: 'noFile' })
  if (getSteamIdentity() !== 'wallpaper-engine') return report({ status: 'standalone', file })

  let text: string
  try {
    text = await fs.promises.readFile(file, 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return report({ status: 'noFile', file })
    return report({ status: 'error', file, error: (err as Error).message })
  }

  if (!isSteamRunning()) return report({ status: 'needsSteam', file })
  try {
    const listed = listedItemIds(text)
    const [subscribed, folders] = await Promise.all([getSubscribedItems(), folderIds(getWorkshopPath())])
    // Steam answers with nothing before it has synced
    if (subscribed.length === 0) return report({ status: 'needsSteam', file, listed: listed.length })
    const subs = new Set(subscribed)
    const stale = listed.filter((id) => !subs.has(id) && !folders.has(id))
    lastCheck = { file, ids: stale }
    return report({
      status: 'ok',
      file,
      listed: listed.length,
      stale: stale.map((id) => ({ id, title: getWallpaper(id)?.title ?? null }))
    })
  } catch (err) {
    return report({ status: 'error', file, error: (err as Error).message })
  }
}

const pad2 = (n: number): string => String(n).padStart(2, '0')

function stamp(): string {
  const d = new Date()
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`
}

async function pruneBackups(file: string): Promise<void> {
  const dir = path.dirname(file)
  const prefix = `${path.basename(file)}.we-manager-`
  const names = (await fs.promises.readdir(dir)).filter((n) => n.startsWith(prefix) && n.endsWith('.bak')).sort()
  for (const name of names.slice(0, Math.max(0, names.length - BACKUPS_KEPT))) {
    await fs.promises.rm(path.join(dir, name), { force: true })
  }
}

// Steam keeps this file in memory and writes it back, so it has to be closed
export async function clearStaleAcf(): Promise<StaleAcfClearResult> {
  const checked = lastCheck
  if (!checked || checked.ids.length === 0) return { status: 'nothing', removed: 0, backup: null, error: null }
  if (isSteamClientRunning()) return { status: 'steamRunning', removed: 0, backup: null, error: null }

  try {
    const text = await fs.promises.readFile(checked.file, 'utf8')
    const folders = await folderIds(getWorkshopPath())
    const listedBefore = listedItemIds(text)
    const listedSet = new Set(listedBefore)
    const doomed = checked.ids.filter((id) => listedSet.has(id) && !folders.has(id))
    if (doomed.length === 0) {
      lastCheck = null
      return { status: 'nothing', removed: 0, backup: null, error: null }
    }

    const cut = removeItemEntries(text, doomed)
    parseAcf(cut.text)
    const listedAfter = listedItemIds(cut.text)
    const doomedSet = new Set(doomed)
    const expected = listedBefore.filter((id) => !doomedSet.has(id))
    const afterSet = new Set(listedAfter)
    if (listedAfter.length !== expected.length || expected.some((id) => !afterSet.has(id))) {
      throw new Error('the edited file does not match what was meant to be removed, nothing was written')
    }

    const backup = `${checked.file}.we-manager-${stamp()}.bak`
    await fs.promises.copyFile(checked.file, backup)
    const mode = (await fs.promises.stat(checked.file)).mode & 0o777
    await writeFileAtomic(checked.file, cut.text, { mode, tmpSuffix: '.we-manager-tmp', fsync: false })
    await pruneBackups(checked.file).catch(() => undefined)

    lastCheck = null
    console.log(`[Steam] Removed ${doomed.length} stale entries from ${checked.file}, old file kept as ${backup}`)
    return { status: 'done', removed: doomed.length, backup, error: null }
  } catch (err) {
    return { status: 'error', removed: 0, backup: null, error: (err as Error).message }
  }
}
