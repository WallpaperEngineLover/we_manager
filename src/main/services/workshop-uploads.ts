import type { WorkshopItem } from '@shared/types'
import type { EditUploadResult } from '@shared/editorCommand'
import { english, type Translator } from '@shared/i18n'
import { isWorkshopId } from '../utils/localLibrary'

export interface UploadsDeps {
  accountId(): Promise<number>
  published(accountId: number, page: number): Promise<{ items: WorkshopItem[]; totalResults: number }>
  deleteRaw(itemId: bigint): Promise<void>
  exists(itemId: string): Promise<boolean>
  sleep(ms: number): Promise<void>
  text?: Translator
}

export interface DeleteResult {
  ok: boolean
  /** Steam still showed the item when the wait ended: the deletion may only be slow to show */
  stillListed?: boolean
  error?: string
}

/** pages of 50, nobody has more than this many wallpapers */
const MAX_PAGES = 40

export async function listUploads(deps: UploadsDeps): Promise<WorkshopItem[]> {
  const account = await deps.accountId()
  const items: WorkshopItem[] = []
  for (let page = 1; page <= MAX_PAGES; page++) {
    const result = await deps.published(account, page)
    items.push(...result.items)
    if (result.items.length === 0 || items.length >= result.totalResults) break
  }
  return items
}

export async function deleteUpload(id: string, deps: UploadsDeps, waitMs = 20000): Promise<DeleteResult> {
  const text = deps.text ?? english
  if (!isWorkshopId(id)) return { ok: false, error: text('uploads.badId') }
  // what the window sent is not trusted: only an item of this user's own list is deleted
  const own = await listUploads(deps)
  if (!own.some((item) => item.publishedFileId === id)) return { ok: false, error: text('uploads.notYours') }

  try {
    // Steam's last answer can be most of a second old after the list, the first look below would then connect again
    await deps.exists(id).catch(() => true)
    await deps.deleteRaw(BigInt(id))
  } catch (err) {
    return { ok: false, error: (err as Error).message }
  }

  // the call gives no answer of its own: the item is gone when Steam stops knowing it
  // well under the second after which the Flatpak connects to Steam again, looking for the Steam process takes some of it:
  // a new connection would end the process that sent the deletion
  const step = 250
  const until = Date.now() + waitMs
  for (let waited = 0; waited < waitMs && Date.now() < until; waited += step) {
    await deps.sleep(step)
    if (!(await deps.exists(id).catch(() => true))) return { ok: true }
  }
  return { ok: true, stillListed: true }
}

export interface EditDeps {
  ownIds(): Promise<string[]>
  localFolder(id: string): Promise<string | null>
  download(id: string): Promise<'started' | 'locked' | 'installed'>
  launch(folder: string, id: string): Promise<{ ok: boolean; message?: string }>
  text?: Translator
}

export async function editUpload(id: string, deps: EditDeps): Promise<EditUploadResult> {
  const text = deps.text ?? english
  if (!isWorkshopId(id)) return { ok: false, status: 'failed', error: text('uploads.badId') }
  if (!(await deps.ownIds()).includes(id)) return { ok: false, status: 'not-yours', error: text('uploads.notYours') }

  let folder = await deps.localFolder(id)
  if (!folder) {
    const outcome = await deps.download(id)
    folder = outcome === 'installed' ? await deps.localFolder(id) : null
    if (!folder) return { ok: false, status: outcome === 'locked' ? 'locked' : 'downloading' }
  }

  const started = await deps.launch(folder, id)
  if (!started.ok) {
    const missing = /not installed/i.test(started.message ?? '')
    return { ok: false, status: missing ? 'no-editor' : 'failed', error: started.message }
  }
  return { ok: true, status: 'opened' }
}
