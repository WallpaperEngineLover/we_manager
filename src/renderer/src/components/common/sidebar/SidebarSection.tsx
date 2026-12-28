import { useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, Loader2, type LucideIcon } from 'lucide-react'
import { t } from '../../../i18n'

interface Props {
  icon: LucideIcon
  title: string
  defaultOpen?: boolean
  busy?: boolean
  badge?: ReactNode
  hint?: string
  children: ReactNode
}

export function CustomBadge() {
  return <span className="rounded-full bg-accent-600/30 px-1.5 normal-case text-accent-300">{t('thumb.customBadge')}</span>
}

export function LiveBadge() {
  return <span className="rounded-full bg-green-600/30 px-1.5 normal-case text-green-300">{t('image.live')}</span>
}

interface HeaderProps extends Pick<Props, 'icon' | 'title' | 'busy' | 'badge' | 'hint'> {
  open: boolean
  onToggle: () => void
}

export function SectionHeader({ icon: Icon, title, busy, badge, hint, open, onToggle }: HeaderProps) {
  return (
    <button
      onClick={onToggle}
      title={hint}
      className="flex w-full items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 hover:text-gray-300"
    >
      {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
      <Icon size={12} />
      <span className="flex-1 text-left">{title}</span>
      {badge}
      {busy && <Loader2 size={11} className="animate-spin" />}
    </button>
  )
}

export default function SidebarSection({ defaultOpen = false, children, ...header }: Props) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="border-t border-fg/5 pt-2">
      <SectionHeader {...header} open={open} onToggle={() => { setOpen((v) => !v) }} />
      {open && children}
    </div>
  )
}
