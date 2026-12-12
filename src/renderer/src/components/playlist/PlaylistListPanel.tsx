import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Download, Keyboard, ListVideo, Pencil, Plus, Trash2, Upload } from 'lucide-react'
import clsx from 'clsx'
import { ContextMenu, MenuItem } from '../common/ContextMenu'
import InlineNameInput from '../common/InlineNameInput'
import ResizableWidth from '../common/ResizableWidth'
import { Reorderable, type useReorder } from '../common/Reorderable'
import { PLAYLIST_ORDER } from '../../hooks/useOrderedPlaylists'
import { useHotkeys } from '../../hooks/useHotkeys'
import HotkeyDialog from '../common/HotkeyDialog'
import type { usePlaybackStates, usePlaylists } from '../../hooks/queries'
import type { PlaylistFileKind } from '@shared/playlistFile'
import PlaylistImportReport from './PlaylistImportReport'
import { usePlaylistTransfer } from './usePlaylistTransfer'
import { t } from '../../i18n'

interface Props {
  playlists: ReturnType<typeof usePlaylists>
  playlistOrder: ReturnType<typeof useReorder>
  playbackStates: ReturnType<typeof usePlaybackStates>
  activePlaylistId: string | null
  setActivePlaylistId: (id: string | null) => void
}

export default function PlaylistListPanel({
  playlists,
  playlistOrder,
  playbackStates,
  activePlaylistId,
  setActivePlaylistId
}: Props) {
  const queryClient = useQueryClient()
  const [creating, setCreating] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [hotkeysOpen, setHotkeysOpen] = useState(false)
  const [exportMenu, setExportMenu] = useState<{ x: number; y: number; id: string } | null>(null)
  const transfer = usePlaylistTransfer(setActivePlaylistId)

  function chooseExport(format: PlaylistFileKind) {
    if (exportMenu) void transfer.exportFile(exportMenu.id, format)
    setExportMenu(null)
  }

  function invalidatePlaylists() {
    void queryClient.invalidateQueries({ queryKey: ['playlists'] })
  }

  async function handleCreate() {
    if (!newTitle.trim()) {
      setCreating(false)
      return
    }
    const playlist = await window.electronAPI.playlist.create(newTitle.trim())
    setNewTitle('')
    setCreating(false)
    invalidatePlaylists()
    setActivePlaylistId(playlist.id)
  }

  async function handleRename(id: string) {
    if (!renameValue.trim()) {
      setRenamingId(null)
      return
    }
    await window.electronAPI.playlist.rename(id, renameValue.trim())
    setRenamingId(null)
    invalidatePlaylists()
  }

  async function handleDelete(id: string, title: string) {
    if (!confirm(t('playlist.deleteConfirm', { title }))) return
    await window.electronAPI.playlist.delete(id)
    if (activePlaylistId === id) setActivePlaylistId(null)
    invalidatePlaylists()
    void queryClient.invalidateQueries({ queryKey: ['playlist-playback-state'] })
  }

  function startCreating() {
    setCreating(true)
    setNewTitle('')
  }

  function startRenaming(id: string, title: string) {
    setRenamingId(id)
    setRenameValue(title)
  }

  function selectBy(step: 1 | -1) {
    if (playlists.length === 0) return
    const at = playlists.findIndex((p) => p.id === activePlaylistId)
    const from = at < 0 && step < 0 ? 0 : at
    setActivePlaylistId(playlists[(from + step + playlists.length) % playlists.length].id)
  }

  const active = playlists.find((p) => p.id === activePlaylistId)
  useHotkeys({
    selectPrevious: () => { selectBy(-1) },
    selectNext: () => { selectBy(1) },
    create: startCreating,
    rename: () => { if (active) startRenaming(active.id, active.title) },
    delete: () => { if (active) void handleDelete(active.id, active.title) }
  })

  return (
    <ResizableWidth storageKey="we-playlist-panel-width" defaultWidth={224} min={160} max={400} edge="right">
    <div className="flex w-full flex-col border-r border-fg/5 overflow-y-auto">
      <div className="flex items-center justify-between px-3 pt-3 pb-1">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-gray-600">
          {t('nav.playlists')}
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={() => { setHotkeysOpen(true) }}
            title={t('hotkeys.title')}
            className="rounded p-0.5 text-gray-600 hover:text-gray-300"
          >
            <Keyboard size={13} />
          </button>
          <button
            onClick={() => void transfer.importFile()}
            title={t('playlist.import')}
            className="rounded p-0.5 text-gray-600 hover:text-gray-300"
          >
            <Download size={13} />
          </button>
          <button
            onClick={startCreating}
            title={t('playlist.create')}
            className="rounded p-0.5 text-gray-600 hover:text-gray-300"
          >
            <Plus size={14} />
          </button>
        </div>
      </div>

      {creating && (
        <div className="flex items-center gap-1 px-3 py-1.5">
          <ListVideo size={14} className="shrink-0 text-gray-500" />
          <InlineNameInput
            value={newTitle}
            onChange={setNewTitle}
            onCommit={() => void handleCreate()}
            onCancel={() => { setCreating(false) }}
            placeholder={t('playlist.namePlaceholder')}
            className="flex-1 bg-transparent text-sm text-gray-200 outline-none placeholder-gray-600"
          />
        </div>
      )}

      {playlists.length === 0 && !creating && (
        <p className="px-3 py-4 text-xs text-gray-600">
          {t('playlist.noneYet')}
        </p>
      )}

      {playlists.map((p) => (
        <Reorderable
          key={p.id}
          group={PLAYLIST_ORDER}
          id={p.id}
          onMove={playlistOrder.move}
          disabled={renamingId === p.id}
        >
        <button
          onClick={() => { setActivePlaylistId(p.id) }}
          className={clsx(
            'group flex w-full items-center gap-2 px-3 py-2 text-sm',
            activePlaylistId === p.id
              ? 'bg-fg/5 text-fg'
              : 'text-gray-400 hover:bg-fg/5 hover:text-gray-200'
          )}
        >
          <ListVideo
            size={14}
            className={clsx(
              'shrink-0',
              playbackStates.some((s) => s.playlistId === p.id) ? 'text-accent-400' : 'text-gray-600'
            )}
          />
          {renamingId === p.id ? (
            <InlineNameInput
              value={renameValue}
              onChange={setRenameValue}
              onCommit={() => void handleRename(p.id)}
              onCancel={() => { setRenamingId(null) }}
              stopClick
              className="flex-1 bg-transparent text-sm text-gray-200 outline-none"
            />
          ) : (
            <span className="flex-1 truncate text-left">{p.title}</span>
          )}
          <span className="text-xs text-gray-600">{p.items.length}</span>
          <span
            onClick={(e) => {
              e.stopPropagation()
              startRenaming(p.id, p.title)
            }}
            className="hidden rounded p-0.5 text-gray-600 hover:text-gray-300 group-hover:block"
          >
            <Pencil size={11} />
          </span>
          <span
            onClick={(e) => {
              e.stopPropagation()
              setExportMenu({ x: e.clientX, y: e.clientY, id: p.id })
            }}
            title={t('playlist.export')}
            className="hidden rounded p-0.5 text-gray-600 hover:text-gray-300 group-hover:block"
          >
            <Upload size={11} />
          </span>
          <span
            onClick={(e) => {
              e.stopPropagation()
              void handleDelete(p.id, p.title)
            }}
            className="hidden rounded p-0.5 text-gray-600 hover:text-red-400 group-hover:block"
          >
            <Trash2 size={11} />
          </span>
        </button>
        </Reorderable>
      ))}

      {exportMenu && (
        <ContextMenu x={exportMenu.x} y={exportMenu.y} onClose={() => { setExportMenu(null) }}>
          <MenuItem onClick={() => { chooseExport('we-manager') }}>{t('playlist.exportOwn')}</MenuItem>
          <MenuItem onClick={() => { chooseExport('wallpaper-engine') }}>{t('playlist.exportWe')}</MenuItem>
        </ContextMenu>
      )}
      {hotkeysOpen && <HotkeyDialog onClose={() => { setHotkeysOpen(false) }} />}
      {transfer.report && <PlaylistImportReport report={transfer.report} onClose={transfer.closeReport} />}
    </div>
    </ResizableWidth>
  )
}
