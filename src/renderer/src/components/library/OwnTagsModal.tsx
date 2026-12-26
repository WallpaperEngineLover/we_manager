import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Loader2 } from 'lucide-react'
import { ipcMessage } from '@shared/ipcError'
import type { WallpaperMeta } from '@shared/types'
import { RATING_TAGS, genresOf } from '@shared/workshop-publish'
import { WE_GENRES } from '../../constants/weFilters'
import { createOpenable } from '../../hooks/createOpenable'
import { useBusy } from '../../hooks/useBusy'
import { failureParts } from '../../utils/wallpaper'
import { Field, RatingSelect } from '../common/FormFields'
import ModalFrame from '../common/ModalFrame'
import { useToast } from '../common/Toast'
import { hasTag } from './libraryFilters'
import { t, tagLabel } from '../../i18n'

const { open: openOwnTags, useOpened } = createOpenable<WallpaperMeta[]>('we:own-tags')
export { openOwnTags }

type Held = 'all' | 'some' | 'none'

function heldBy(wallpapers: WallpaperMeta[], tag: string): Held {
  const count = wallpapers.filter((w) => hasTag(w.tags, tag)).length
  if (count === 0) return 'none'
  return count === wallpapers.length ? 'all' : 'some'
}

function commonRating(wallpapers: WallpaperMeta[]): string {
  const [first] = wallpapers
  const same = wallpapers.every((w) => w.contentRating === first.contentRating)
  return (same && RATING_TAGS.find((tag) => tag.toLowerCase() === first.contentRating)) || ''
}

function allGenres(wallpapers: WallpaperMeta[]): string[] {
  return genresOf({ tags: [...WE_GENRES, ...wallpapers.flatMap((w) => w.tags)] })
}

function OwnTagsModal({ wallpapers, onClose }: { wallpapers: WallpaperMeta[]; onClose: () => void }) {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const [busy, run] = useBusy()
  const [genres] = useState(() => allGenres(wallpapers))
  const [changes, setChanges] = useState<Record<string, boolean>>({})
  const [before] = useState(() => commonRating(wallpapers))
  const [rating, setRating] = useState(before)
  const add = genres.filter((tag) => changes[tag] === true)
  const remove = genres.filter((tag) => changes[tag] === false)
  const changed = add.length > 0 || remove.length > 0 || rating !== before

  async function save() {
    try {
      const result = await window.electronAPI.library.editOwnTags(
        wallpapers.map((w) => w.id),
        { add, remove, rating: rating !== before ? rating : undefined }
      )
      showToast([t('ownTags.done', { count: result.changed }), ...failureParts(result.failed)].join(', '), { warning: result.failed.length > 0 })
      onClose()
    } catch (err) {
      showToast(ipcMessage(err), { warning: true })
    }
    for (const key of ['library', 'library-tags']) void queryClient.invalidateQueries({ queryKey: [key] })
  }

  return (
    <ModalFrame
      title={
        <>
          {t('ownTags.action')}
          <span className="ml-2 text-xs font-normal text-gray-500">
            {wallpapers.length === 1 ? wallpapers[0].title : t('ownTags.count', { count: wallpapers.length })}
          </span>
        </>
      }
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button onClick={onClose} disabled={busy} className="rounded-lg bg-fg/5 px-4 py-2 text-sm text-gray-300 hover:bg-fg/10">
            {t('common.cancel')}
          </button>
          <button
            onClick={() => void run(save)}
            disabled={busy || !changed}
            className="flex items-center gap-1.5 rounded-lg bg-accent-600 px-4 py-2 text-sm font-medium text-white hover:bg-accent-500 disabled:opacity-50"
          >
            {busy && <Loader2 size={14} className="animate-spin" />} {t('common.save')}
          </button>
        </>
      }
    >
      <span className="text-xs text-gray-400">{t('create.genres')}</span>
      <div className="flex flex-wrap gap-1">
        {genres.map((tag) => {
          const held = heldBy(wallpapers, tag)
          const some = changes[tag] === undefined && held === 'some'
          const on = changes[tag] ?? held === 'all'
          return (
            <button
              key={tag}
              aria-pressed={some ? 'mixed' : on}
              title={some ? t('ownTags.some') : undefined}
              onClick={() => { setChanges((prev) => ({ ...prev, [tag]: !on })) }}
              className={clsx(
                'rounded border px-2 py-0.5 text-xs',
                on ? 'border-transparent bg-accent-600 text-white' : 'bg-fg/5 text-gray-400 hover:bg-fg/10',
                !on && (some ? 'border-dashed border-accent-500' : 'border-transparent')
              )}
            >
              {tagLabel(tag)}
            </button>
          )
        })}
      </div>
      <Field label={t('publish.rating')}>
        <RatingSelect value={rating} onChange={setRating}>
          {!before && <option value="">{t('ownTags.keepRating')}</option>}
        </RatingSelect>
      </Field>
      <p className="text-xs text-gray-500">{t('ownTags.hint')}</p>
    </ModalFrame>
  )
}

export function OwnTagsHost() {
  const [opened, close] = useOpened()
  return opened && <OwnTagsModal wallpapers={opened.payload} onClose={close} />
}
