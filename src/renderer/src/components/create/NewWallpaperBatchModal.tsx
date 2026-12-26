import { Loader2 } from 'lucide-react'
import { t } from '../../i18n'
import ModalFrame from '../common/ModalFrame'
import { openNewWallpapers } from './newWallpaperQueue'
import type { NewWallpaperBatch } from './useNewWallpaperBatch'

const buttonClass = 'rounded-lg bg-fg/5 px-4 py-2 text-sm text-gray-300 hover:bg-fg/10 disabled:opacity-50'
const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1)

export default function NewWallpaperBatchModal({ state: { batch, stopping, stop, close } }: { state: NewWallpaperBatch }) {
  if (!batch) return null
  const { paths, done, failed, running } = batch
  // the first file was added from its form
  const total = paths.length + 1
  const added = done - failed.length + 1
  const left = [...failed.map(({ path }) => path), ...paths.slice(done)]

  function openRest() {
    close()
    openNewWallpapers(left)
  }

  return (
    <ModalFrame
      title={t('create.batchTitle')}
      footer={
        running ? (
          <button onClick={stop} disabled={stopping} className={buttonClass}>{t('create.batchStop')}</button>
        ) : (
          <>
            {left.length > 0 && <button onClick={openRest} className={buttonClass}>{t('create.batchRest')}</button>}
            <button onClick={close} className={buttonClass}>{t('common.close')}</button>
          </>
        )
      }
    >
      <p className="flex items-center gap-2 text-sm text-gray-300">
        {running && <Loader2 size={14} className="animate-spin" />}
        {t('create.batchAdded', { added, total })}
      </p>
      <progress value={done + 1} max={total} className="h-1.5 w-full accent-accent-500" />
      {running && <p className="truncate text-xs text-gray-500" title={paths[done]}>{nameOf(paths[done] ?? '')}</p>}
      {failed.length > 0 && (
        <div className="space-y-1 text-xs">
          <p className="text-red-300">{t('create.batchFailed')}</p>
          {failed.map(({ path, error }) => (
            <p key={path} className="text-gray-400" title={path}>
              <span className="text-gray-200">{nameOf(path)}</span>: {error}
            </p>
          ))}
        </div>
      )}
    </ModalFrame>
  )
}
