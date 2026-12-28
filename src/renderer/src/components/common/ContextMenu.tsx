import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ChevronRight, Folder, FolderInput, Heart, HeartOff, ThumbsDown, ThumbsUp, Trash2, type LucideIcon } from 'lucide-react'
import clsx from 'clsx'
import type { FolderTarget } from '../../hooks/queries'
import { useClickOutside } from '../../hooks/useClickOutside'
import { useClampedPosition, useSubmenuPlacement } from '../../hooks/useContextMenuPosition'
import { useStableCallback } from '../../hooks/useStableCallback'
import { t } from '../../i18n'

const POPUP_CLASS = 'rounded-xl border border-fg/10 bg-popup/95 p-1 shadow-2xl shadow-black/30 backdrop-blur-md'

// one submenu at a time, two would lie over each other
const OpenSubMenu = createContext<[string | null, (id: string | null) => void]>([null, () => undefined])

export function ContextMenu({
  x,
  y,
  onClose,
  className = 'min-w-[200px]',
  children
}: {
  x: number
  y: number
  onClose: () => void
  className?: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  useClickOutside(ref, onClose)
  const openSubMenu = useState<string | null>(null)
  const close = useStableCallback(onClose)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      close()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => { window.removeEventListener('keydown', onKeyDown, true) }
  }, [close])
  const pos = useClampedPosition(ref, { x, y })

  return (
    <div
      ref={ref}
      className={clsx('fixed z-50 text-sm', POPUP_CLASS, className)}
      style={{ left: pos.x, top: pos.y }}
    >
      <OpenSubMenu value={openSubMenu}>{children}</OpenSubMenu>
    </div>
  )
}

export function MenuItem({
  icon: Icon,
  danger = false,
  disabled = false,
  onClick,
  children
}: {
  icon?: LucideIcon
  danger?: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={clsx(
        'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5',
        disabled ? 'cursor-not-allowed text-gray-500' : 'hover:bg-fg/5',
        !disabled && (danger ? 'text-red-400' : 'text-gray-300')
      )}
    >
      {Icon && <Icon size={12} />}
      {children}
    </button>
  )
}

export function MenuSeparator() {
  return <div className="mx-1 my-1 border-t border-fg/5" />
}

export function MenuSelectionCount({ count }: { count: number }) {
  if (count < 2) return null
  return <div className="mb-1 border-b border-fg/5 px-3 py-1 text-xs text-gray-600">{t('menu.selected', { count })}</div>
}

export function VoteMenuItems({ onVote }: { onVote: (up: boolean) => void }) {
  return (
    <>
      <MenuItem icon={ThumbsUp} onClick={() => { onVote(true) }}>
        {t('vote.like')}
      </MenuItem>
      <MenuItem icon={ThumbsDown} onClick={() => { onVote(false) }}>
        {t('vote.dislike')}
      </MenuItem>
    </>
  )
}

export function FavoriteMenuItems({
  ids,
  favorites,
  onFavorite
}: {
  ids: string[]
  favorites: Set<string>
  onFavorite: (ids: string[], add: boolean) => void
}) {
  const toAdd = ids.filter((id) => !favorites.has(id))
  const toRemove = ids.filter((id) => favorites.has(id))
  return (
    <>
      {toAdd.length > 0 && (
        <MenuItem icon={Heart} onClick={() => { onFavorite(toAdd, true) }}>
          {t('favorite.add')}
        </MenuItem>
      )}
      {toRemove.length > 0 && (
        <MenuItem icon={HeartOff} onClick={() => { onFavorite(toRemove, false) }}>
          {t('favorite.remove')}
        </MenuItem>
      )}
    </>
  )
}

export function SubMenu({
  icon: Icon,
  label,
  empty,
  children
}: {
  icon: LucideIcon
  label: ReactNode
  empty?: string
  children: ReactNode
}) {
  const id = useId()
  const [openId, setOpenId] = useContext(OpenSubMenu)
  const open = openId === id
  const subRef = useRef<HTMLDivElement>(null)
  const { side, shiftY, maxHeight } = useSubmenuPlacement(subRef, open)
  const isEmpty = Array.isArray(children) ? children.length === 0 : !children

  return (
    <div className="relative">
      <button
        onClick={() => { setOpenId(open ? null : id) }}
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-gray-300 hover:bg-fg/5"
      >
        <Icon size={12} /> {label}
        <ChevronRight size={12} className="ml-auto" />
      </button>
      {open && (
        <div
          ref={subRef}
          className={clsx(
            'absolute top-0 min-w-[160px] overflow-y-auto',
            POPUP_CLASS,
            side === 'left' ? 'right-full mr-1' : 'left-full ml-1'
          )}
          style={{ top: shiftY, maxHeight }}
        >
          {isEmpty && empty && <div className="px-3 py-1.5 text-gray-500">{empty}</div>}
          {children}
        </div>
      )}
    </div>
  )
}

export function FolderMenuItems({
  moveTargets,
  hasFolder,
  onMove,
  onRemove
}: {
  moveTargets: FolderTarget[]
  hasFolder: boolean
  onMove: (folderId: string) => void
  onRemove: () => void
}) {
  return (
    <>
      <SubMenu icon={FolderInput} label={t('folder.moveTo')} empty={t('folder.noOthers')}>
        {moveTargets.map((f) => (
          <MenuItem key={f.id} icon={Folder} onClick={() => { onMove(f.id) }}>
            {f.label}
          </MenuItem>
        ))}
      </SubMenu>
      {hasFolder && (
        <MenuItem icon={Trash2} danger onClick={onRemove}>
          {t('folder.removeFrom')}
        </MenuItem>
      )}
    </>
  )
}
