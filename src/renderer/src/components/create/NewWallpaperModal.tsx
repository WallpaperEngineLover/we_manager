import { ListPlus, Loader2, Plus } from 'lucide-react'
import ModalFrame from '../common/ModalFrame'
import { openPublish } from '../workshop/PublishModal'
import { ProblemList } from '../workshop/PublishParts'
import { t } from '../../i18n'
import { CreatedNote, FileSummary, PreviewPicker, ProjectFields } from './NewWallpaperParts'
import type { SharedFields } from './useNewWallpaperBatch'
import { useNewWallpaper, type NewWallpaperState } from './useNewWallpaper'

function Body({ state, source }: { state: NewWallpaperState; source: string }) {
  const { draft, createdFolder, error, problems } = state
  return (
    <>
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
    </>
  )
}

interface Props {
  source: string
  waiting: number
  onDone: () => void
  onAddRest: (shared: SharedFields) => void
}

export default function NewWallpaperModal({ source, waiting, onDone, onAddRest }: Props) {
  const state = useNewWallpaper(source)
  const creating = state.busy === 'create'
  const dismiss = state.createdFolder ? 'common.close' : waiting > 0 ? 'create.skip' : 'common.cancel'

  return (
    <ModalFrame
      title={
        <>
          {t('create.title')}
          {waiting > 0 && <span className="ml-2 text-xs font-normal text-gray-500">{t('create.waiting', { count: waiting })}</span>}
        </>
      }
      onClose={onDone}
      closeLabel={t(dismiss)}
      takesFileDrops
      busy={creating}
      footer={
        <>
          <button onClick={onDone} disabled={creating} className="rounded-lg bg-fg/5 px-4 py-2 text-sm text-gray-300 hover:bg-fg/10">
            {t(dismiss)}
          </button>
          {!state.createdFolder && waiting > 0 && (
            <button
              onClick={() => { state.create(onAddRest) }}
              disabled={!state.canCreate}
              title={t('create.addAllHint')}
              className="flex items-center gap-1.5 rounded-lg bg-fg/5 px-4 py-2 text-sm text-gray-300 hover:bg-fg/10 disabled:opacity-50"
            >
              <ListPlus size={14} /> {t('create.addAll', { count: waiting + 1 })}
            </button>
          )}
          {!state.createdFolder && (
            <button
              onClick={() => { state.create() }}
              disabled={!state.canCreate}
              className="flex items-center gap-1.5 rounded-lg bg-accent-600 px-4 py-2 text-sm font-medium text-white hover:bg-accent-500 disabled:opacity-50"
            >
              {creating ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} {t('create.add')}
            </button>
          )}
        </>
      }
    >
      <Body state={state} source={source} />
    </ModalFrame>
  )
}
