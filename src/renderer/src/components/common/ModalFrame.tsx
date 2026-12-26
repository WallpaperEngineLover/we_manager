import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import { t } from '../../i18n'

interface Props {
  title: ReactNode
  /** no close button in the title bar without it */
  onClose?: () => void
  closeLabel?: string
  takesFileDrops?: boolean
  busy?: boolean
  wide?: boolean
  footer: ReactNode
  children: ReactNode
}

export default function ModalFrame({ title, onClose, closeLabel = t('common.close'), takesFileDrops, busy, wide, footer, children }: Props) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div role="dialog" aria-modal="true" data-takes-file-drops={takesFileDrops} className={`flex max-h-full w-full ${wide ? 'max-w-3xl' : 'max-w-xl'} flex-col rounded-2xl bg-card shadow-xl`}>
        <div className="flex items-center justify-between gap-3 border-b border-fg/5 px-4 py-3">
          <h2 className="truncate text-base font-medium text-gray-100">{title}</h2>
          {onClose && (
            <button onClick={onClose} disabled={busy} aria-label={closeLabel} className="rounded p-1 text-gray-400 hover:bg-fg/10">
              <X size={16} />
            </button>
          )}
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">{children}</div>
        <div className="flex justify-end gap-2 border-t border-fg/5 px-4 py-3">{footer}</div>
      </div>
    </div>
  )
}

export function PopupFrame({ title, className, onClose, children }: { title: string; className: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-8">
      <div role="dialog" aria-modal="true" className={`flex w-full flex-col rounded-xl border border-fg/10 bg-popup shadow-2xl ${className}`}>
        <div className="flex items-center justify-between border-b border-fg/5 px-4 py-3">
          <h3 className="text-sm font-semibold text-gray-100">{title}</h3>
          <button onClick={onClose} className="rounded p-1 text-gray-500 hover:bg-fg/5 hover:text-gray-300">
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}
