import { Loader2, Plus, X } from 'lucide-react'
import { openPublish } from '../workshop/PublishModal'
import { ProblemList } from '../workshop/PublishParts'
import { t } from '../../i18n'
import { CreatedNote, FileSummary, PreviewPicker, ProjectFields } from './NewWallpaperParts'
import { useNewWallpaper, type NewWallpaperState } from './useNewWallpaper'

function Body({ state, source }: { state: NewWallpaperState; source: string }) {
  const { draft, createdFolder, error, problems } = state
  return (
    <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
      {draft ? <FileSummary draft={draft} /> : <p className="truncate text-xs text-gray-500" title={source}>{source}</p>}
      {!draft && !error && <Loader2 size={16} className="animate-spin text-gray-400" />}
      {draft && !createdFolder && (
        <>
          <PreviewPicker state={state} />
          <ProjectFields state={state} />
          <ProblemList problems={problems} />
        </>
      )}
      {createdFolder && <CreatedNote folder={createdFolder} onPublish={() => { openPublish(createdFolder) }} />}
      {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
    </div>
  )
}

export default function NewWallpaperModal({ source, waiting, onDone }: { source: string; waiting: number; onDone: () => void }) {
  const state = useNewWallpaper(source)
  const creating = state.busy === 'create'
  const dismiss = state.createdFolder ? 'common.close' : waiting > 0 ? 'create.skip' : 'common.cancel'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div role="dialog" aria-modal="true" data-takes-file-drops className="flex max-h-full w-full max-w-xl flex-col rounded-2xl bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-fg/5 px-4 py-3">
          <h2 className="text-base font-medium text-gray-100">
            {t('create.title')}
            {waiting > 0 && <span className="ml-2 text-xs font-normal text-gray-500">{t('create.waiting', { count: waiting })}</span>}
          </h2>
          <button onClick={onDone} disabled={creating} aria-label={t(dismiss)} className="rounded p-1 text-gray-400 hover:bg-fg/10">
            <X size={16} />
          </button>
        </div>

        <Body state={state} source={source} />

        <div className="flex justify-end gap-2 border-t border-fg/5 px-4 py-3">
          <button onClick={onDone} disabled={creating} className="rounded-lg bg-fg/5 px-4 py-2 text-sm text-gray-300 hover:bg-fg/10">
            {t(dismiss)}
          </button>
          {!state.createdFolder && (
            <button
              onClick={state.create}
              disabled={!state.canCreate}
              className="flex items-center gap-1.5 rounded-lg bg-accent-600 px-4 py-2 text-sm font-medium text-white hover:bg-accent-500 disabled:opacity-50"
            >
              {creating ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} {t('create.add')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
