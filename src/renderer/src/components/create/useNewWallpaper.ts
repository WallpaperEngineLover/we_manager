import { useEffect, useState } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { RATING_TAGS, formTextProblems } from '@shared/workshop-publish'
import { ipcMessage } from '@shared/ipcError'
import type { NewWallpaperDraft, NewWallpaperFields } from '@shared/newWallpaper'
import type { ExtraLibrary } from '@shared/types'
import { useConfig } from '../../hooks/queries'
import { usePersistentState } from '../../hooks/usePersistentState'
import { t } from '../../i18n'
import type { SharedFields } from './useNewWallpaperBatch'

const EMPTY_FORM: NewWallpaperFields = { title: '', description: '', genres: [], rating: RATING_TAGS[0], schemeColor: '#000000' }

export function invalidateNewWallpaper(queryClient: QueryClient): void {
  for (const key of ['library', 'library-tags', 'config']) void queryClient.invalidateQueries({ queryKey: [key] })
}

type Busy = 'capture' | 'pick' | 'create' | null

function useDestination(fallback: string | undefined) {
  const configured = useConfig()?.extraLibraries
  const [stored, setStored] = usePersistentState('we-new-wallpaper-library', '', (value) => (typeof value === 'string' ? value : ''))
  const [picked, setPicked] = useState<string | null>(null)
  const libraries: ExtraLibrary[] = [...(configured ?? [])]
  for (const path of [fallback, picked]) {
    if (path && !libraries.some((library) => library.path === path)) {
      libraries.push({ path, name: path === fallback ? t('create.libraryName') : path })
    }
  }
  const value = libraries.find((library) => library.path === stored)?.path ?? ''

  async function pickFolder() {
    const folder = await window.electronAPI.config.pickFolder(t('create.pickLibrary'))
    if (!folder) return
    setPicked(folder)
    setStored(folder)
  }

  return { libraries, value, select: setStored, pickFolder }
}

export function useNewWallpaper(source: string) {
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<NewWallpaperDraft | null>(null)
  const [form, setForm] = useState<NewWallpaperFields>(EMPTY_FORM)
  const [busy, setBusy] = useState<Busy>(null)
  const [error, setError] = useState('')
  const [createdFolder, setCreatedFolder] = useState<string | null>(null)
  const destination = useDestination(draft?.defaultLibrary)

  useEffect(() => {
    let stale = false
    let token: string | null = null
    window.electronAPI.newWallpaper.draft(source).then(
      (found) => {
        if (stale) {
          void window.electronAPI.newWallpaper.discard(found.token)
          return
        }
        token = found.token
        setDraft(found)
        setForm((prev) => ({ ...prev, title: found.suggestedTitle }))
      },
      (err: unknown) => { if (!stale) setError(ipcMessage(err)) }
    )
    return () => {
      stale = true
      if (token) void window.electronAPI.newWallpaper.discard(token)
    }
  }, [source])

  async function during(kind: NonNullable<Busy>, work: () => Promise<void>) {
    setBusy(kind)
    setError('')
    try {
      await work()
    } catch (err) {
      setError(ipcMessage(err))
    } finally {
      setBusy(null)
    }
  }

  const changePreview = (kind: 'capture' | 'pick', make: (token: string) => Promise<string | null>) => {
    if (!draft || busy) return
    void during(kind, async () => {
      const next = await make(draft.token)
      if (next) setDraft((prev) => prev && { ...prev, preview: next })
    })
  }

  function create(then?: (shared: SharedFields) => void) {
    if (!draft) return
    void during('create', async () => {
      const result = await window.electronAPI.newWallpaper.create({ ...form, token: draft.token, libraryPath: destination.value })
      if (!result.ok) {
        setError(result.error)
        return
      }
      invalidateNewWallpaper(queryClient)
      if (then) then({ genres: form.genres, rating: form.rating, schemeColor: form.schemeColor, libraryPath: destination.value })
      else setCreatedFolder(result.folder)
    })
  }

  const problems = formTextProblems(form.title, form.description)

  return {
    draft,
    form,
    change: (patch: Partial<NewWallpaperFields>) => { setForm((prev) => ({ ...prev, ...patch })) },
    capture: () => { changePreview('capture', (token) => window.electronAPI.newWallpaper.capturePreview(token)) },
    choose: (picture?: string) => { changePreview('pick', (token) => window.electronAPI.newWallpaper.choosePreview(token, picture)) },
    destination,
    busy,
    error,
    problems,
    createdFolder,
    canCreate: !!draft?.preview && !busy && problems.length === 0 && !!destination.value,
    create
  }
}

export type NewWallpaperState = ReturnType<typeof useNewWallpaper>
