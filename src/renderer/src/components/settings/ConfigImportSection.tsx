import { useState } from 'react'
import { ListVideo, Loader2, Upload } from 'lucide-react'
import FolderPlaylistsDialog from '../playlist/FolderPlaylistsDialog'
import { useFolderPlaylists } from '../../hooks/queries'
import { t } from '../../i18n'
import type { ConfigImport } from './useConfigImport'

interface Props {
  configImport: ConfigImport
}

export default function ConfigImportSection({ configImport }: Props) {
  const { importStatus, importing, handleImportConfig } = configImport
  const folderPlaylists = useFolderPlaylists()
  const [restoring, setRestoring] = useState(false)

  return (
    <div>
      <label className="block text-xs font-medium uppercase tracking-wide text-gray-500">
        {t('settings.weConfig')}
      </label>
      <p className="mt-1 text-xs text-gray-600">
        {t('settings.weConfigHint')}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          onClick={() => void handleImportConfig()}
          disabled={importing}
          className="flex items-center gap-2 rounded-lg bg-fg/5 px-4 py-2 text-sm text-gray-300 hover:bg-fg/10 disabled:opacity-50"
        >
          {importing ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
          {t('settings.importConfig')}
        </button>
        {folderPlaylists.length > 0 && (
          <button
            onClick={() => { setRestoring(true) }}
            className="flex items-center gap-2 rounded-lg bg-fg/5 px-4 py-2 text-sm text-gray-300 hover:bg-fg/10"
          >
            <ListVideo size={14} />
            {t('playlist.foldersAction')}
          </button>
        )}
      </div>
      {restoring && <FolderPlaylistsDialog onClose={() => { setRestoring(false) }} />}
      {importStatus && (
        <p className="mt-2 text-xs text-gray-400">{importStatus}</p>
      )}
    </div>
  )
}
