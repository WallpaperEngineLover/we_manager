import { memo, useState, type ComponentType, type ReactNode } from 'react'
import { Check, Search } from 'lucide-react'
import type { WallpaperMeta } from '@shared/types'
import { useStableCallback } from '../../hooks/useStableCallback'
import { getPreviewSrc } from '../../utils/preview'
import { PopupFrame } from './ModalFrame'
import PreviewImage from './PreviewImage'
import { t } from '../../i18n'

export function PickerFrame({ title, wide = false, onClose, children }: { title: string; wide?: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <PopupFrame title={title} onClose={onClose} className={`h-full max-h-[600px] ${wide ? 'max-w-4xl' : 'max-w-2xl'}`}>
      {children}
    </PopupFrame>
  )
}

export function PickerSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="relative flex-1">
      <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500" />
      <input
        autoFocus
        type="text"
        placeholder={t('picker.search')}
        value={value}
        onChange={(e) => { onChange(e.target.value) }}
        className="w-full rounded-lg bg-fg/5 py-1.5 pl-8 pr-3 text-sm text-gray-200 placeholder-gray-500 outline-none focus:ring-1 focus:ring-accent-500"
      />
    </div>
  )
}

function PickerGrid({ loading, empty, onNearEnd, children }: { loading: boolean; empty: boolean; onNearEnd: () => void; children: ReactNode }) {
  return (
    <div
      className="flex-1 overflow-y-auto p-3"
      onScroll={({ currentTarget: { scrollHeight, scrollTop, clientHeight } }) => { if (scrollHeight - scrollTop < clientHeight * 3) onNearEnd() }}
    >
      {loading && <p className="p-4 text-center text-xs text-gray-500">{t('common.loading')}</p>}
      {!loading && empty && <p className="p-4 text-center text-xs text-gray-500">{t('picker.empty')}</p>}
      <div className="grid grid-cols-3 gap-2">{children}</div>
    </div>
  )
}

interface PickerCardProps {
  wallpaper: WallpaperMeta
  selected: boolean
  onPick: (wallpaper: WallpaperMeta) => void
  LeadingIcon?: ComponentType<{ wallpaper: WallpaperMeta }>
}

const PickerCard = memo(function PickerCard({ wallpaper, selected, onPick, LeadingIcon }: PickerCardProps) {
  const previewSrc = getPreviewSrc(wallpaper)
  return (
    <button
      onClick={() => { onPick(wallpaper) }}
      data-preview-hover=""
      className={`group relative overflow-hidden rounded-xl bg-card text-left transition-all ${
        selected ? 'ring-2 ring-accent-500' : 'hover:ring-1 hover:ring-accent-500/50'
      }`}
    >
      <div className="aspect-video bg-sunken">
        {previewSrc ? (
          <PreviewImage src={previewSrc} alt={wallpaper.title} />
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-gray-600">{t('card.noPreview')}</div>
        )}
      </div>
      <div className="flex items-center justify-between gap-1 p-2">
        <span className="flex min-w-0 items-center gap-1 text-xs text-gray-300" title={wallpaper.title}>
          {LeadingIcon && <LeadingIcon wallpaper={wallpaper} />}
          <span className="truncate">{wallpaper.title}</span>
        </span>
        {selected && <Check size={12} className="shrink-0 text-accent-400" />}
      </div>
    </button>
  )
})

// a library can have thousands, and every card is an image
const PORTION = 150

export function PickerWallpapers({
  wallpapers,
  loading,
  isSelected,
  onPick,
  LeadingIcon
}: {
  wallpapers: WallpaperMeta[]
  loading: boolean
  isSelected: (wallpaper: WallpaperMeta) => boolean
  onPick: (wallpaper: WallpaperMeta) => void
  LeadingIcon?: ComponentType<{ wallpaper: WallpaperMeta }>
}) {
  // the whole library is in here, a click must only draw the cards it changed
  const pick = useStableCallback(onPick)
  const [count, setCount] = useState(PORTION)
  return (
    <PickerGrid loading={loading} empty={wallpapers.length === 0} onNearEnd={() => { if (count < wallpapers.length) setCount(count + PORTION) }}>
      {wallpapers.slice(0, count).map((w) => (
        <PickerCard
          key={w.id}
          wallpaper={w}
          selected={isSelected(w)}
          onPick={pick}
          LeadingIcon={LeadingIcon}
        />
      ))}
    </PickerGrid>
  )
}
