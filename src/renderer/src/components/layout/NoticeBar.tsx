import type { ReactNode } from 'react'
import { X } from 'lucide-react'

export default function NoticeBar({ icon, children, action, onDismiss, dismissTitle, role }: {
  icon: ReactNode
  children: ReactNode
  action?: ReactNode
  onDismiss: () => void
  dismissTitle: string
  role?: 'status'
}) {
  return (
    <div role={role} className="flex items-center gap-3 border-b border-fg/10 bg-pane px-4 py-2 text-sm text-gray-300">
      {icon}
      <span className="flex-1">{children}</span>
      {action}
      <button
        onClick={onDismiss}
        title={dismissTitle}
        className="rounded p-1 text-gray-500 hover:bg-fg/5 hover:text-gray-300"
      >
        <X size={14} />
      </button>
    </div>
  )
}
