import { useCallback, useEffect, useState } from 'react'
import { Upload, X } from 'lucide-react'
import {
  FORM_TEXT_CODES,
  formTextProblems,
  isGenreName,
  tagsFor,
  type PublishInspection,
  type PublishProgress,
  type PublishResult
} from '@shared/workshop-publish'
import { createOpenable } from '../../hooks/createOpenable'
import { t } from '../../i18n'
import {
  EMPTY_FORM,
  FolderPicker,
  ProblemList,
  PublishFields,
  PublishOutcome,
  UploadProgress,
  inspectionSummary,
  type PublishForm
} from './PublishParts'

const { open: openPublishWindow, useOpened: usePublishOpened } = createOpenable<string | null>('we:publish-wallpaper')

export function openPublish(folder?: string): void {
  openPublishWindow(folder ?? null)
}

export function PublishHost() {
  const [opened, close] = usePublishOpened()
  return opened ? <PublishModal initialFolder={opened.payload} onClose={close} /> : null
}

function PublishModal({ initialFolder, onClose }: { initialFolder: string | null; onClose: () => void }) {
  const [inspection, setInspection] = useState<PublishInspection | null>(null)
  const [looking, setLooking] = useState(false)
  const [form, setForm] = useState<PublishForm>(EMPTY_FORM)
  const [rights, setRights] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [result, setResult] = useState<PublishResult | null>(null)
  const [progress, setProgress] = useState<PublishProgress | null>(null)
  const change = (patch: Partial<PublishForm>): void => { setForm((prev) => ({ ...prev, ...patch })) }

  const show = useCallback((found: PublishInspection) => {
    setInspection(found)
    setForm((prev) => ({
      ...prev,
      title: found.draft.title,
      description: found.draft.description,
      genres: found.draft.genres.join(', '),
      rating: found.draft.rating,
      resolution: found.draft.resolution
    }))
    setResult(null)
  }, [])

  async function choose() {
    const folder = await window.electronAPI.workshop.pickPublishFolder()
    if (!folder) return
    setLooking(true)
    try {
      show(await window.electronAPI.workshop.inspectPublish(folder))
    } catch (err) {
      setResult({ ok: false, error: (err as Error).message })
    } finally {
      setLooking(false)
    }
  }

  useEffect(() => {
    if (!initialFolder) return
    let stale = false
    void window.electronAPI.workshop.inspectPublish(initialFolder).then(
      (found) => { if (!stale) show(found) },
      (err: unknown) => { if (!stale) setResult({ ok: false, error: (err as Error).message }) }
    )
    return () => { stale = true }
  }, [initialFolder, show])

  useEffect(() => window.electronAPI.on.publishProgress(setProgress), [])

  const genreList = form.genres.split(',').map((tag) => tag.trim()).filter(isGenreName)
  const formProblems = formTextProblems(form.title, form.description)

  const draft = inspection?.draft
  const isAsset = draft?.type === 'Asset'
  const tags = draft
    ? tagsFor({ type: draft.type, rating: form.rating, resolution: isAsset ? '' : form.resolution, genres: genreList, features: draft.features })
    : []
  const canStart = !!inspection?.canPublish && formProblems.length === 0 && rights && !uploading && !result?.ok

  async function start() {
    if (!inspection) return
    setUploading(true)
    setProgress(null)
    try {
      const { title, description, rating, resolution, visibility, changeNote } = form
      setResult(
        await window.electronAPI.workshop.publish({
          folder: inspection.folder,
          title,
          description,
          genres: genreList,
          rating,
          resolution,
          visibility,
          changeNote
        })
      )
      void window.electronAPI.workshop.inspectPublish(inspection.folder).then(setInspection)
    } catch (err) {
      setResult({ ok: false, error: (err as Error).message })
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div role="dialog" aria-modal="true" className="flex max-h-full w-full max-w-xl flex-col rounded-2xl bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-fg/5 px-4 py-3">
          <h2 className="text-base font-medium text-gray-100">{t('publish.title')}</h2>
          <button onClick={onClose} disabled={uploading} className="rounded p-1 text-gray-400 hover:bg-fg/10">
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
          <FolderPicker folder={inspection?.folder} looking={looking} disabled={uploading} onChoose={() => void choose()} />

          {inspection && (
            <>
              <ProblemList problems={[...inspection.problems.filter((problem) => !FORM_TEXT_CODES.has(problem.code)), ...formProblems]} />
              <PublishFields form={form} isAsset={isAsset} onChange={change} />
              <p className="text-xs text-gray-500">{inspectionSummary(inspection, tags)}</p>
              <label className="flex items-start gap-2 text-xs text-gray-300">
                <input type="checkbox" checked={rights} onChange={(e) => { setRights(e.target.checked) }} className="mt-0.5" />
                <span>{t('publish.rights')}</span>
              </label>
            </>
          )}

          {uploading && <UploadProgress progress={progress} />}
          {result && <PublishOutcome result={result} />}
        </div>

        <div className="flex justify-end gap-2 border-t border-fg/5 px-4 py-3">
          <button onClick={onClose} disabled={uploading} className="rounded-lg bg-fg/5 px-4 py-2 text-sm text-gray-300 hover:bg-fg/10">
            {t('common.close')}
          </button>
          <button
            onClick={() => void start()}
            disabled={!canStart}
            className="flex items-center gap-1.5 rounded-lg bg-accent-600 px-4 py-2 text-sm font-medium text-white hover:bg-accent-500 disabled:opacity-50"
          >
            <Upload size={14} /> {t('publish.start')}
          </button>
        </div>
      </div>
    </div>
  )
}
