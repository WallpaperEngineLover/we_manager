import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ipcMessage } from '@shared/ipcError'
import type { NewWallpaperDraft, NewWallpaperRequest } from '@shared/newWallpaper'
import { formTextProblems } from '@shared/workshop-publish'
import { useLweInstalled } from '../../hooks/queries'
import { invalidateNewWallpaper } from './useNewWallpaper'

export type SharedFields = Pick<NewWallpaperRequest, 'genres' | 'rating' | 'schemeColor' | 'libraryPath'>

interface Batch {
  paths: string[]
  /** files gone through, the one filled in by hand is not counted */
  done: number
  failed: { path: string; error: string }[]
  running: boolean
}

export function titleFor({ suggestedTitle, fileName }: Pick<NewWallpaperDraft, 'suggestedTitle' | 'fileName'>): string {
  const letters = [...(suggestedTitle || fileName)]
  while (formTextProblems(letters.join(''), '').some((problem) => problem.code === 'title-long')) letters.pop()
  return letters.join('').trim()
}

async function addOne(path: string, shared: SharedFields, canCapture: boolean): Promise<void> {
  const api = window.electronAPI.newWallpaper
  const draft = await api.draft(path)
  try {
    if (!draft.preview && canCapture) await api.capturePreview(draft.token)
    const result = await api.create({ ...shared, token: draft.token, title: titleFor(draft), description: '' })
    if (!result.ok) throw new Error(result.error)
  } catch (err) {
    void api.discard(draft.token)
    throw err
  }
}

export function useNewWallpaperBatch() {
  const queryClient = useQueryClient()
  const canCapture = useLweInstalled()
  const [batch, setBatch] = useState<Batch | null>(null)
  const [stopping, setStopping] = useState(false)
  const stopped = useRef(false)

  async function start(paths: string[], shared: SharedFields) {
    stopped.current = false
    setStopping(false)
    let now: Batch = { paths, done: 0, failed: [], running: true }
    setBatch(now)
    // one at a time: a large video is copied and may need the engine for its preview
    for (const path of paths) {
      if (stopped.current) break
      let { failed } = now
      try {
        await addOne(path, shared, canCapture)
      } catch (err) {
        failed = [...failed, { path, error: ipcMessage(err) }]
      }
      now = { ...now, done: now.done + 1, failed }
      setBatch(now)
    }
    setBatch({ ...now, running: false })
    invalidateNewWallpaper(queryClient)
  }

  return {
    batch,
    stopping,
    start,
    stop: () => {
      stopped.current = true
      setStopping(true)
    },
    close: () => { setBatch(null) }
  }
}

export type NewWallpaperBatch = ReturnType<typeof useNewWallpaperBatch>
