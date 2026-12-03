import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ipcMessage } from '@shared/ipcError'
import { leftSomethingOut, type PlaylistExportResult, type PlaylistFileKind, type PlaylistImportResult } from '@shared/playlistFile'
import { useToast } from '../common/Toast'
import { t } from '../../i18n'

const MESSAGE_MS = 8000

function exportedText(result: PlaylistExportResult): string {
  const params = { title: result.title, path: result.path, backup: result.backup ?? '' }
  if (result.format === 'we-manager') return t('playlist.exported', params)
  const written = t(result.backup ? 'playlist.exportedWe' : 'playlist.exportedWeNew', params)
  return result.leftOut > 0 ? `${written} ${t('playlist.exportLeftOut', { count: result.leftOut })}` : written
}

export function usePlaylistTransfer(onImported: (playlistId: string) => void) {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const [report, setReport] = useState<PlaylistImportResult | null>(null)

  async function importFile() {
    try {
      const result = await window.electronAPI.playlist.importFile()
      if (!result) return
      void queryClient.invalidateQueries({ queryKey: ['playlists'] })
      if (result.imported.length > 0) onImported(result.imported[0].id)
      if (result.imported.length === 0 || leftSomethingOut(result)) setReport(result)
      else showToast(t('playlist.importDone', { titles: result.imported.map((p) => p.title).join(', ') }), { durationMs: MESSAGE_MS })
    } catch (err) {
      showToast(t('playlist.importFailed', { error: ipcMessage(err) }), { warning: true, durationMs: MESSAGE_MS })
    }
  }

  async function exportFile(id: string, format: PlaylistFileKind) {
    try {
      const result = await window.electronAPI.playlist.exportFile(id, format)
      if (result) showToast(exportedText(result), { warning: result.leftOut > 0, durationMs: MESSAGE_MS })
    } catch (err) {
      showToast(t('playlist.exportFailed', { error: ipcMessage(err) }), { warning: true, durationMs: MESSAGE_MS })
    }
  }

  return { report, closeReport: () => { setReport(null) }, importFile, exportFile }
}
