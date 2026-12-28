import { useCallback, useEffect, useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import {
  FORM_TEXT_CODES,
  formTextProblems,
  isGenreName,
  tagsFor,
  updatesEarlierItem,
  type PublishInspection,
  type PublishProgress,
  type PublishResult
} from '@shared/workshop-publish'
import { ipcMessage } from '@shared/ipcError'
import ModalFrame from '../common/ModalFrame'
import PrimaryButton from '../common/PrimaryButton'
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

// Steam did not say whose the earlier item is or who may see it
const visibilityUnknown = (inspection: PublishInspection): boolean =>
  updatesEarlierItem(inspection) && !inspection.visibility

const { open: openPublishWindow, useOpened: usePublishOpened } = createOpenable<string | null>('we:publish-wallpaper')

export function openPublish(folder?: string): void {
  openPublishWindow(folder ?? null)
}

export function PublishHost() {
  const [opened, close] = usePublishOpened()
  const [shown, setShown] = useState(opened)
  const [uploading, setUploading] = useState(false)
  // a folder handed over during an upload waits until the window with the upload's outcome is closed
  const [waiting, setWaiting] = useState(false)
  if (opened !== shown && !waiting) {
    if (uploading) setWaiting(true)
    else setShown(opened)
  }
  if (!shown) return null
  return (
    <PublishModal
      key={shown.id}
      initialFolder={shown.payload}
      uploading={uploading}
      setUploading={setUploading}
      onClose={() => { if (waiting) setWaiting(false); else close() }}
    />
  )
}

interface PublishModalProps {
  initialFolder: string | null
  uploading: boolean
  setUploading: (uploading: boolean) => void
  onClose: () => void
}

function PublishModal({ initialFolder, uploading, setUploading, onClose }: PublishModalProps) {
  const [inspection, setInspection] = useState<PublishInspection | null>(null)
  const [looking, setLooking] = useState(!!initialFolder)
  const [picking, setPicking] = useState(false)
  const [form, setForm] = useState<PublishForm>(EMPTY_FORM)
  const [rights, setRights] = useState(false)
  const [result, setResult] = useState<PublishResult | null>(null)
  const [progress, setProgress] = useState<PublishProgress | null>(null)
  const change = (patch: Partial<PublishForm>): void => { setForm((prev) => ({ ...prev, ...patch })) }

  // only the newest look at a folder counts
  const lastLook = useRef(0)

  const show = useCallback((found: PublishInspection) => {
    setInspection(found)
    setForm({
      ...EMPTY_FORM,
      title: found.draft.title,
      description: found.draft.description,
      genres: found.draft.genres.join(', '),
      rating: found.draft.rating,
      resolution: found.draft.resolution,
      visibility: found.visibility ?? (visibilityUnknown(found) ? '' : EMPTY_FORM.visibility)
    })
    setRights(false)
    setResult(null)
  }, [])

  const look = useCallback(async (folder: string) => {
    const mine = ++lastLook.current
    setLooking(true)
    try {
      const found = await window.electronAPI.workshop.inspectPublish(folder)
      if (mine === lastLook.current) show(found)
    } catch (err) {
      if (mine === lastLook.current) setResult({ ok: false, error: ipcMessage(err) })
    } finally {
      if (mine === lastLook.current) setLooking(false)
    }
  }, [show])

  // after an upload the form stays as it was filled in, only "leave as it is" ends once the visibility is known
  function lookAgain(found: PublishInspection) {
    setInspection(found)
    setForm((prev) => ({ ...prev, visibility: prev.visibility || (found.visibility ?? '') }))
  }

  async function choose() {
    setPicking(true)
    const folder = await window.electronAPI.workshop.pickPublishFolder().finally(() => { setPicking(false) })
    if (folder) await look(folder)
  }

  useEffect(() => {
    if (initialFolder) void look(initialFolder)
  }, [initialFolder, look])

  useEffect(() => window.electronAPI.on.publishProgress(setProgress), [])

  const genreList = form.genres.split(',').map((tag) => tag.trim()).filter(isGenreName)
  const formProblems = formTextProblems(form.title, form.description)

  const draft = inspection?.draft
  const isAsset = draft?.type === 'Asset'
  const tags = draft
    ? tagsFor({ type: draft.type, rating: form.rating, resolution: isAsset ? '' : form.resolution, genres: genreList, features: draft.features })
    : []
  const canStart = !!inspection?.canPublish && formProblems.length === 0 && rights && !uploading && !looking && !picking && !result?.ok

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
          visibility: visibility || undefined,
          changeNote
        })
      )
      const mine = ++lastLook.current
      void window.electronAPI.workshop.inspectPublish(inspection.folder).then((found) => { if (mine === lastLook.current) lookAgain(found) }, () => {})
    } catch (err) {
      setResult({ ok: false, error: ipcMessage(err) })
    } finally {
      setUploading(false)
    }
  }

  return (
    <ModalFrame
      title={t('publish.title')}
      onClose={onClose}
      busy={uploading}
      footer={
        <>
          <button onClick={onClose} disabled={uploading} className="rounded-lg bg-fg/5 px-4 py-2 text-sm text-gray-300 hover:bg-fg/10">
            {t('common.close')}
          </button>
          <PrimaryButton
            onClick={() => void start()}
            disabled={!canStart}
            icon={Upload}
          >
            {t('publish.start')}
          </PrimaryButton>
        </>
      }
    >
      <FolderPicker folder={inspection?.folder} looking={looking} disabled={uploading} onChoose={() => void choose()} />

      {inspection && (
        <>
          <ProblemList problems={[...inspection.problems.filter((problem) => !FORM_TEXT_CODES.has(problem.code)), ...formProblems]} />
          <PublishFields form={form} isAsset={isAsset} canKeepVisibility={visibilityUnknown(inspection)} onChange={change} />
          <p className="text-xs text-gray-500">{inspectionSummary(inspection, tags)}</p>
          <label className="flex items-start gap-2 text-xs text-gray-300">
            <input type="checkbox" checked={rights} onChange={(e) => { setRights(e.target.checked) }} className="mt-0.5" />
            <span>{t('publish.rights')}</span>
          </label>
        </>
      )}

      {uploading && <UploadProgress progress={progress} />}
      {result && <PublishOutcome result={result} />}
    </ModalFrame>
  )
}
