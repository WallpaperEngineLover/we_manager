import { useState } from 'react'
import { ListVideo } from 'lucide-react'
import NoticeBar from './NoticeBar'
import FolderPlaylistsDialog from '../playlist/FolderPlaylistsDialog'
import { useFolderPlaylists } from '../../hooks/queries'
import { usePersistentState } from '../../hooks/usePersistentState'
import { t } from '../../i18n'

export default function FolderPlaylistsNotice() {
  const [dismissed, setDismissed] = usePersistentState('we-folder-playlists-dismissed', false, (v) => v === true)
  const folders = useFolderPlaylists(!dismissed)
  const [open, setOpen] = useState(false)

  return (
    <>
      {!dismissed && folders.length > 0 && (
        <NoticeBar
          role="status"
          icon={<ListVideo size={16} className="shrink-0 text-accent-400" />}
          onDismiss={() => { setDismissed(true) }}
          dismissTitle={t('update.dismiss')}
          action={
            <button
              onClick={() => { setOpen(true) }}
              className="rounded bg-accent-600 px-3 py-1 text-xs font-medium text-white hover:bg-accent-500"
            >
              {t('playlist.foldersAction')}
            </button>
          }
        >
          {t('playlist.foldersNotice')}
        </NoticeBar>
      )}
      {open && (
        <FolderPlaylistsDialog onClose={() => { setOpen(false) }} onRestored={() => { setDismissed(true) }} />
      )}
    </>
  )
}
