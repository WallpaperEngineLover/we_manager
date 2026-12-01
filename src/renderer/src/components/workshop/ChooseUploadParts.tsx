import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import type { WorkshopItem } from '@shared/types'
import { t } from '../../i18n'

export interface UploadList {
  items: WorkshopItem[] | null
  error: string
  setError: (message: string) => void
}

export function useUploadList(): UploadList {
  const [items, setItems] = useState<WorkshopItem[] | null>(null)
  const [error, setError] = useState('')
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
  return { items, error, setError }
}

function UploadTile({ item, selected, busy, onSelect }: { item: WorkshopItem; selected: boolean; busy: boolean; onSelect: () => void }) {
  return (
    <button
      onClick={onSelect}
      disabled={busy}
      className={`overflow-hidden rounded-lg text-left ring-2 ${selected ? 'ring-accent-500' : 'ring-transparent hover:ring-fg/20'}`}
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

export function UploadGrid({ items, error, selected, busy, onSelect }: {
  items: WorkshopItem[] | null
  error: string
  selected: string | null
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
          selected={item.publishedFileId === selected}
          busy={busy}
          onSelect={() => { onSelect(item.publishedFileId) }}
        />
      ))}
    </div>
  )
}
