import { useState } from 'react'
import { ipcMessage } from '@shared/ipcError'
import { leftSomethingOut, type PlaylistImportResult } from '@shared/playlistFile'
import PromptDialog from '../common/PromptDialog'
import ToggleRow from '../common/ToggleRow'
import { useToast } from '../common/Toast'
import { useBusy } from '../../hooks/useBusy'
import PlaylistImportReport from './PlaylistImportReport'
import { useFolderPlaylists, useInvalidateAfterConfigImport } from '../../hooks/queries'
import { t } from '../../i18n'

interface Props {
  onClose: () => void
  onRestored?: () => void
}

export default function FolderPlaylistsDialog({ onClose, onRestored }: Props) {
  const folders = useFolderPlaylists()
  const invalidate = useInvalidateAfterConfigImport()
  const { showToast } = useToast()
  const [busy, runBusy] = useBusy()
  const [removeFolders, setRemoveFolders] = useState(false)
  const [report, setReport] = useState<PlaylistImportResult | null>(null)

  const restore = (): Promise<void> => runBusy(async () => {
    try {
      const result = await window.electronAPI.playlist.restoreFolderPlaylists(removeFolders)
      showToast(t('playlist.foldersDone', { restored: result.report.imported.length, removed: result.removed }), { durationMs: 6000 })
      onRestored?.()
      if (leftSomethingOut(result.report)) setReport(result.report)
      else onClose()
    } catch (err) {
      showToast(t('playlist.foldersFailed', { error: ipcMessage(err) }), { warning: true, durationMs: 8000 })
    } finally {
      invalidate()
    }
  })

  if (report) return <PlaylistImportReport report={report} onClose={onClose} />

  return (
    <PromptDialog titleId="folder-playlists-title" onCancel={onClose}>
      <h3 id="folder-playlists-title" className="text-sm font-semibold text-gray-100">{t('playlist.foldersTitle')}</h3>
      <p className="mt-1 text-xs text-gray-500">{t('playlist.foldersIntro')}</p>
      <ul className="mt-3 max-h-48 overflow-y-auto text-sm text-gray-200">
        {folders.map((f) => (
          <li key={f.folderId} className="flex justify-between gap-3">
            <span className="truncate">{f.title}</span>
            <span className="shrink-0 text-gray-500">
              {f.exists ? t('playlist.foldersExists') : t('playlist.count', { count: f.count })}
            </span>
          </li>
        ))}
      </ul>
      <ToggleRow on={removeFolders} onToggle={() => { setRemoveFolders(!removeFolders) }}>
        <span className="text-xs text-gray-400">{t('playlist.foldersDelete')}</span>
      </ToggleRow>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="rounded-lg px-3 py-1.5 text-sm text-gray-300 hover:bg-fg/5">
          {t('common.cancel')}
        </button>
        <button
          type="button"
          autoFocus
          disabled={busy}
          onClick={() => void restore()}
          className="rounded-lg bg-accent-600 px-3 py-1.5 text-sm text-white hover:bg-accent-500 disabled:opacity-50"
        >
          {t('playlist.foldersConfirm')}
        </button>
      </div>
    </PromptDialog>
  )
}
