import { useCallback } from 'react'
import { FilePlus2 } from 'lucide-react'
import { withoutDot } from '@shared/constants'
import { NEW_SOURCE_EXTENSIONS, kindOfFile } from '@shared/newWallpaper'
import { useToast } from '../common/Toast'
import { t } from '../../i18n'
import NewWallpaperBatchModal from './NewWallpaperBatchModal'
import NewWallpaperModal from './NewWallpaperModal'
import { openNewWallpapers, useNewWallpaperQueue } from './newWallpaperQueue'
import { useFileDrop } from './useFileDrop'
import { useNewWallpaperBatch, type SharedFields } from './useNewWallpaperBatch'

const FORMATS = withoutDot(NEW_SOURCE_EXTENSIONS).join(', ')

export function NewWallpaperHost() {
  const { queue, next, drop } = useNewWallpaperQueue()
  const batch = useNewWallpaperBatch()
  const { showToast } = useToast()

  const dropped = useCallback((files: File[]) => {
    const paths = files.map((file) => window.electronAPI.newWallpaper.pathForFile(file))
    const usable = paths.filter((path) => path && kindOfFile(path))
    if (usable.length < files.length) showToast(t('create.unsupported', { formats: FORMATS }), { warning: true, durationMs: 8000 })
    if (usable.length > 0) openNewWallpapers(usable)
  }, [showToast])

  const dragging = useFileDrop(dropped)
  const current = batch.batch ? undefined : queue[0]

  function addRest(shared: SharedFields) {
    drop(queue)
    void batch.start(queue.slice(1).map((file) => file.path), shared)
  }

  return (
    <>
      {current && <NewWallpaperModal key={current.id} source={current.path} waiting={queue.length - 1} onDone={next} onAddRest={addRest} />}
      <NewWallpaperBatchModal state={batch} />
      {dragging && !current && !batch.batch && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-8">
          <div className="flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-accent-500 bg-card px-10 py-8 text-center">
            <FilePlus2 size={28} className="text-accent-400" />
            <p className="text-sm font-medium text-gray-100">{t('create.dropHere')}</p>
            <p className="max-w-xs text-xs text-gray-400">{FORMATS}</p>
          </div>
        </div>
      )}
    </>
  )
}
