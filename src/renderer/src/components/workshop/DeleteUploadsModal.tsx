import { useEffect, useState } from 'react'
import { AlertTriangle, Loader2, Trash2, X } from 'lucide-react'
import type { WorkshopItem } from '@shared/types'
import { createOpenable } from '../../hooks/createOpenable'
import { useBusy } from '../../hooks/useBusy'
import { t } from '../../i18n'

const { open: openDeleteUploads, useOpened: useDeleteUploadsOpened } = createOpenable('we:delete-uploads')

export { openDeleteUploads }

export function DeleteUploadsHost() {
  const [opened, close] = useDeleteUploadsOpened()
  return opened ? <DeleteUploadsModal onClose={close} /> : null
}

function DeleteUploadsModal({ onClose }: { onClose: () => void }) {
  const [items, setItems] = useState<WorkshopItem[] | null>(null)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, runBusy] = useBusy()
  const [note, setNote] = useState('')

  useEffect(() => {
    let stale = false
    window.electronAPI.workshop.listUploads().then(
      (found) => { if (!stale) setItems(found) },
      (err: unknown) => {
        if (stale) return
        setItems([])
        setError((err as Error).message)
      }
    )
    return () => { stale = true }
  }, [])

  const current = items?.find((item) => item.publishedFileId === selected)

  async function remove() {
    if (!current) return
    setNote('')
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div role="dialog" aria-modal="true" className="flex max-h-full w-full max-w-3xl flex-col rounded-2xl bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-fg/5 px-4 py-3">
          <h2 className="text-base font-medium text-gray-100">{t('uploads.title')}</h2>
          <button onClick={onClose} disabled={busy} className="rounded p-1 text-gray-400 hover:bg-fg/10">
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
          <div className="flex items-start gap-2 rounded-lg bg-red-500/10 p-3 text-xs text-red-200">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            <span>{t('uploads.danger')}</span>
          </div>
          {error && <p className="text-xs text-red-300">{error}</p>}
          {note && <p className="text-xs text-green-300">{note}</p>}

          {items === null && (
            <p className="flex items-center gap-2 text-sm text-gray-400">
              <Loader2 size={14} className="animate-spin" /> {t('uploads.loading')}
            </p>
          )}
          {items?.length === 0 && !error && <p className="text-sm text-gray-400">{t('uploads.empty')}</p>}

          {items && items.length > 0 && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {items.map((item) => (
                <button
                  key={item.publishedFileId}
                  onClick={() => { setSelected(item.publishedFileId); setConfirming(false) }}
                  disabled={busy}
                  className={`overflow-hidden rounded-lg text-left ring-2 ${
                    item.publishedFileId === selected ? 'ring-red-400' : 'ring-transparent hover:ring-fg/20'
                  }`}
                >
                  {item.previewUrl ? (
                    <img src={item.previewUrl} alt="" className="aspect-square w-full bg-sunken object-cover" />
                  ) : (
                    <div className="aspect-square w-full bg-sunken" />
                  )}
                  <span className="block truncate bg-fg/5 px-2 py-1 text-xs text-gray-200" title={item.title}>{item.title}</span>
                </button>
              ))}
            </div>
          )}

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
        </div>

        <div className="flex justify-between border-t border-fg/5 px-4 py-3">
          <button
            onClick={() => { setConfirming(true) }}
            disabled={!current || busy || confirming}
            className="flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-500 disabled:opacity-50"
          >
            <Trash2 size={14} /> {t('uploads.delete')}
          </button>
          <button onClick={onClose} disabled={busy} className="rounded-lg bg-fg/5 px-4 py-2 text-sm text-gray-300 hover:bg-fg/10">
            {t('common.close')}
          </button>
        </div>
      </div>
    </div>
  )
}
