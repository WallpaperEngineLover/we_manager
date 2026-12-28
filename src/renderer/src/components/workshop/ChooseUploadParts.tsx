import { useEffect, useState, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import type { WorkshopItem } from '@shared/types'
import { ipcMessage } from '@shared/ipcError'
import { t } from '../../i18n'
import ModalFrame from '../common/ModalFrame'

export function useUploadList() {
  const [items, setItems] = useState<WorkshopItem[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let stale = false
    window.electronAPI.workshop.listUploads().then(
      (found) => { if (!stale) setItems(found) },
      (err: unknown) => {
        if (stale) return
        setItems([])
        setError(ipcMessage(err))
      }
    )
    return () => { stale = true }
  }, [])
  return { items, setItems, error, setError }
}

export function UploadWindow({ title, busy, action, onClose, children }: {
  title: string
  busy: boolean
  action: ReactNode
  onClose: () => void
  children: ReactNode
}) {
  return (
    <ModalFrame
      title={title}
      onClose={onClose}
      busy={busy}
      wide
      footer={
        <>
          {action}
          <button onClick={onClose} disabled={busy} className="ml-auto rounded-lg bg-fg/5 px-4 py-2 text-sm text-gray-300 hover:bg-fg/10">
            {t('common.close')}
          </button>
        </>
      }
    >
      {children}
    </ModalFrame>
  )
}

function UploadTile({ item, ring, busy, onSelect }: { item: WorkshopItem; ring: string; busy: boolean; onSelect: () => void }) {
  return (
    <button
      onClick={onSelect}
      disabled={busy}
      className={`overflow-hidden rounded-lg text-left ring-2 ${ring}`}
    >
      {item.previewUrl ? (
        <img src={item.previewUrl} alt="" className="aspect-square w-full bg-sunken object-cover" />
      ) : (
        <div className="aspect-square w-full bg-sunken" />
      )}
      <span className="block truncate bg-fg/5 px-2 py-1 text-xs text-gray-200" title={item.title}>{item.title}</span>
    </button>
  )
}

export function UploadGrid({ items, error, selected, selectedRing = 'ring-accent-500', busy, onSelect }: {
  items: WorkshopItem[] | null
  error: string
  selected: string | null
  selectedRing?: string
  busy: boolean
  onSelect: (id: string) => void
}) {
  if (items === null) {
    return (
      <p className="flex items-center gap-2 text-sm text-gray-400">
        <Loader2 size={14} className="animate-spin" /> {t('uploads.loading')}
      </p>
    )
  }
  if (items.length === 0) return error ? null : <p className="text-sm text-gray-400">{t('uploads.empty')}</p>
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
      {items.map((item) => (
        <UploadTile
          key={item.publishedFileId}
          item={item}
          ring={item.publishedFileId === selected ? selectedRing : 'ring-transparent hover:ring-fg/20'}
          busy={busy}
          onSelect={() => { onSelect(item.publishedFileId) }}
        />
      ))}
    </div>
  )
}
