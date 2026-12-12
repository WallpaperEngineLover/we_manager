import { useState } from 'react'
import { Loader2, Pencil, X } from 'lucide-react'
import { createOpenable } from '../../hooks/createOpenable'
import { useBusy } from '../../hooks/useBusy'
import { t } from '../../i18n'
import { UploadGrid, useUploadList } from './ChooseUploadParts'
import { uploadOutcome } from './chooseUploadOutcome'

const { open: openChooseUpload, useOpened: useChooseUploadOpened } = createOpenable('we:choose-upload')

export { openChooseUpload }

export function ChooseUploadHost() {
  const [opened, close] = useChooseUploadOpened()
  return opened ? <ChooseUploadModal onClose={close} /> : null
}

function ChooseUploadModal({ onClose }: { onClose: () => void }) {
  const { items, error, setError } = useUploadList()
  const [note, setNote] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const [busy, runBusy] = useBusy()

  const current = items?.find((item) => item.publishedFileId === selected)

  async function open() {
    if (!current) return
    await runBusy(async () => {
      setError('')
      setNote('')
      const outcome = uploadOutcome(await window.electronAPI.workshop.editUpload(current.publishedFileId), current.title)
      if (outcome.close) onClose()
      setNote(outcome.note)
      setError(outcome.error)
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div role="dialog" aria-modal="true" className="flex max-h-full w-full max-w-3xl flex-col rounded-2xl bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-fg/5 px-4 py-3">
          <h2 className="text-base font-medium text-gray-100">{t('chooseUpload.title')}</h2>
          <button onClick={onClose} disabled={busy} className="rounded p-1 text-gray-400 hover:bg-fg/10">
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
          <p className="text-xs text-gray-400">{t('chooseUpload.hint')}</p>
          {error && <p className="text-xs text-red-300">{error}</p>}
          {note && <p className="text-xs text-green-300">{note}</p>}
          <UploadGrid items={items} error={error} selected={selected} busy={busy} onSelect={setSelected} />
        </div>

        <div className="flex justify-between border-t border-fg/5 px-4 py-3">
          <button
            onClick={() => void open()}
            disabled={!current || busy}
            className="flex items-center gap-1.5 rounded-lg bg-accent-600 px-4 py-2 text-sm font-medium text-white hover:bg-accent-500 disabled:opacity-50"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Pencil size={14} />} {t('chooseUpload.open')}
          </button>
          <button onClick={onClose} disabled={busy} className="rounded-lg bg-fg/5 px-4 py-2 text-sm text-gray-300 hover:bg-fg/10">
            {t('common.close')}
          </button>
        </div>
      </div>
    </div>
  )
}
