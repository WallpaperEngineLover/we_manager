import { useState } from 'react'
import { AlertTriangle, Loader2, Trash2 } from 'lucide-react'
import { createOpenable } from '../../hooks/createOpenable'
import { useBusy } from '../../hooks/useBusy'
import { t } from '../../i18n'
import { UploadGrid, UploadWindow, useUploadList } from './ChooseUploadParts'

const { open: openDeleteUploads, useOpened: useDeleteUploadsOpened } = createOpenable('we:delete-uploads')

export { openDeleteUploads }

export function DeleteUploadsHost() {
  const [opened, close] = useDeleteUploadsOpened()
  return opened ? <DeleteUploadsModal onClose={close} /> : null
}

function DeleteUploadsModal({ onClose }: { onClose: () => void }) {
  const { items, setItems, error, setError } = useUploadList()
  const [selected, setSelected] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, runBusy] = useBusy()
  const [note, setNote] = useState('')

  const current = items?.find((item) => item.publishedFileId === selected)

  async function remove() {
    if (!current) return
    setNote('')
    setError('')
    await runBusy(async () => {
      try {
        const result = await window.electronAPI.workshop.deleteUpload(current.publishedFileId)
        if (result.ok) {
          setItems((prev) => prev?.filter((item) => item.publishedFileId !== current.publishedFileId) ?? null)
          setSelected(null)
          setNote(result.stillListed ? t('uploads.stillListed', { title: current.title }) : t('uploads.deleted', { title: current.title }))
        } else {
          setError(t('uploads.failed', { title: current.title, error: result.error ?? '' }))
        }
      } finally {
        setConfirming(false)
      }
    })
  }

  return (
    <UploadWindow
      title={t('uploads.title')}
      busy={busy}
      onClose={onClose}
      action={
        <button
          onClick={() => { setConfirming(true) }}
          disabled={!current || busy || confirming}
          className="flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-500 disabled:opacity-50"
        >
          <Trash2 size={14} /> {t('uploads.delete')}
        </button>
      }
    >
      <div className="flex items-start gap-2 rounded-lg bg-red-500/10 p-3 text-xs text-red-200">
        <AlertTriangle size={14} className="mt-0.5 shrink-0" />
        <span>{t('uploads.danger')}</span>
      </div>
      {error && <p className="text-xs text-red-300">{error}</p>}
      {note && <p className="text-xs text-green-300">{note}</p>}
      <UploadGrid
        items={items}
        error={error}
        selected={selected}
        selectedRing="ring-red-400"
        busy={busy}
        onSelect={(id) => { setSelected(id); setConfirming(false) }}
      />

      {confirming && current && (
        <div className="space-y-2 rounded-lg border border-red-400/40 bg-red-500/10 p-3">
          <p className="text-sm font-medium text-red-200">{t('uploads.confirmTitle', { title: current.title })}</p>
          <p className="text-xs text-red-100">{t('uploads.confirmBody', { title: current.title })}</p>
          <div className="flex justify-end gap-2">
            <button onClick={() => { setConfirming(false) }} disabled={busy} className="rounded-lg bg-fg/5 px-3 py-1.5 text-sm text-gray-300 hover:bg-fg/10">
              {t('common.cancel')}
            </button>
            <button
              onClick={() => void remove()}
              disabled={busy}
              className="flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-500 disabled:opacity-50"
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} {t('uploads.delete')}
            </button>
          </div>
        </div>
      )}
    </UploadWindow>
  )
}
