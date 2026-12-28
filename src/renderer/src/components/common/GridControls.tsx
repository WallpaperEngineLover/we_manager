import type { ReactNode } from 'react'
import { ChevronDown, ChevronUp, Loader2, Search, SlidersHorizontal, X, type LucideIcon } from 'lucide-react'
import clsx from 'clsx'
import type { MarqueeStore } from '../../hooks/useMarquee'
import { marqueeRectOf } from '../../utils/gridSelection'
import { PAGE_SIZES } from '../../hooks/usePersistentState'
import { t, inSentence } from '../../i18n'


export function PanelToggle({
  icon: Icon,
  label,
  open,
  activeCount = 0,
  compact = false,
  onClick
}: {
  icon: LucideIcon
  label: string
  open: boolean
  activeCount?: number
  compact?: boolean
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      title={open ? t('panel.hide', { panel: inSentence(label) }) : t('panel.show', { panel: inSentence(label) })}
      className={clsx(
        'flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors',
        open || activeCount > 0 ? 'bg-accent-600 text-white' : 'bg-fg/5 text-gray-300 hover:bg-fg/10'
      )}
    >
      <Icon size={14} />
      {!compact && label}
      {activeCount > 0 && <span className="rounded-full bg-fg/20 px-1.5 text-xs">{activeCount}</span>}
    </button>
  )
}

export function FiltersToggle({
  open,
  activeCount,
  compact = false,
  onClick
}: {
  open: boolean
  activeCount: number
  compact?: boolean
  onClick: () => void
}) {
  return <PanelToggle icon={SlidersHorizontal} label={t('panel.filters')} open={open} activeCount={activeCount} compact={compact} onClick={onClick} />
}

export function ResetFiltersButton({ onClick, compact = false }: { onClick: () => void; compact?: boolean }) {
  return (
    <button
      onClick={onClick}
      title={compact ? t('common.reset') : undefined}
      aria-label={t('common.reset')}
      className="flex items-center gap-1 rounded-lg bg-fg/5 px-3 py-2 text-sm text-gray-300 hover:bg-fg/10"
    >
      <X size={14} />
      {!compact && t('common.reset')}
    </button>
  )
}

export function SearchInput({
  value,
  placeholder,
  title,
  onChange
}: {
  value: string
  placeholder: string
  title?: string
  onChange: (value: string) => void
}) {
  return (
    <div className="relative min-w-[9rem] max-w-md flex-1">
      <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
      <input
        type="text"
        placeholder={placeholder}
        title={title}
        value={value}
        onChange={(e) => { onChange(e.target.value) }}
        className="w-full rounded-lg bg-fg/5 py-2 pl-9 pr-3 text-sm text-gray-200 placeholder-gray-500 outline-none focus:ring-1 focus:ring-accent-500"
      />
    </div>
  )
}

export function ToolbarButton({
  icon,
  busy = false,
  small = false,
  disabled,
  title,
  className,
  onClick,
  children
}: {
  icon: ReactNode
  busy?: boolean
  small?: boolean
  disabled?: boolean
  title?: string
  className?: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={clsx('flex items-center gap-2 rounded-lg bg-fg/5 px-3 text-sm text-gray-300 hover:bg-fg/10 disabled:opacity-50', small ? 'py-1.5' : 'py-2', className)}
    >
      {busy ? <Loader2 size={14} className="animate-spin" /> : icon}
      {children}
    </button>
  )
}

export function ActionsToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button
      onClick={onToggle}
      title={open ? t('library.actionsHide') : t('library.actionsShow')}
      aria-expanded={open}
      className="rounded-lg bg-fg/5 px-2 py-2 text-sm text-gray-300 hover:bg-fg/10"
    >
      {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
    </button>
  )
}

export function LoadingSpinner() {
  return (
    <div className="flex h-40 items-center justify-center text-gray-500">
      <Loader2 size={24} className="animate-spin" />
    </div>
  )
}

export function MarqueeOverlay({ marquee }: { marquee: MarqueeStore }) {
  const { drawn } = marquee.use()
  const rect = drawn && marqueeRectOf(drawn)
  if (!rect || rect.width <= 3 || rect.height <= 3) return null
  return (
    <div
      className="pointer-events-none absolute z-20 border border-accent-500 bg-accent-500/15"
      style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
    />
  )
}

export function Pagination({
  page,
  totalPages,
  canNext = page < totalPages,
  onPage,
  children
}: {
  page: number
  totalPages: number
  canNext?: boolean
  onPage: (page: number) => void
  children: ReactNode
}) {
  return (
    <div className="flex items-center gap-2 text-xs text-gray-400">
      <button
        disabled={page <= 1}
        onClick={() => { onPage(Math.max(1, page - 1)) }}
        className="rounded bg-fg/5 px-2.5 py-1 text-gray-300 hover:bg-fg/10 disabled:opacity-40"
      >
        {t('pagination.prev')}
      </button>
      <span>{children}</span>
      <button
        disabled={!canNext}
        onClick={() => { onPage(page + 1) }}
        className="rounded bg-fg/5 px-2.5 py-1 text-gray-300 hover:bg-fg/10 disabled:opacity-40"
      >
        {t('common.next')}
      </button>
    </div>
  )
}

export function PageSizeSelect({
  value,
  onChange,
  className,
  label = String
}: {
  value: number
  onChange: (size: number) => void
  className: string
  label?: (size: number) => string
}) {
  return (
    <select value={value} onChange={(e) => { onChange(Number(e.target.value)) }} className={className}>
      {PAGE_SIZES.map((size) => (
        <option key={size} value={size}>{label(size)}</option>
      ))}
    </select>
  )
}
