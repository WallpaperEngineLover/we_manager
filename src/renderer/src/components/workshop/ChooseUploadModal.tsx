import { useState } from 'react'
import { Loader2, Pencil } from 'lucide-react'
import { createOpenable } from '../../hooks/createOpenable'
import { useBusy } from '../../hooks/useBusy'
import { t } from '../../i18n'
import { UploadGrid, UploadWindow, useUploadList } from './ChooseUploadParts'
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
    <UploadWindow
      title={t('chooseUpload.title')}
      busy={busy}
      onClose={onClose}
      action={
        <button
          onClick={() => void open()}
          disabled={!current || busy}
          className="flex items-center gap-1.5 rounded-lg bg-accent-600 px-4 py-2 text-sm font-medium text-white hover:bg-accent-500 disabled:opacity-50"
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Pencil size={14} />} {t('chooseUpload.open')}
        </button>
      }
    >
      <p className="text-xs text-gray-400">{t('chooseUpload.hint')}</p>
      {error && <p className="text-xs text-red-300">{error}</p>}
      {note && <p className="text-xs text-green-300">{note}</p>}
      <UploadGrid items={items} error={error} selected={selected} busy={busy} onSelect={setSelected} />
    </UploadWindow>
  )
}
