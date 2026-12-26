import { useState, type DragEvent } from 'react'
import { Camera, CheckCircle2, ImagePlus, Loader2, Upload } from 'lucide-react'
import clsx from 'clsx'
import type { NewWallpaperDraft } from '@shared/newWallpaper'
import { WE_GENRES } from '../../constants/weFilters'
import { useLweInstalled } from '../../hooks/queries'
import { toggle } from '../../utils/array'
import { formatFileSize } from '../../utils/format'
import { ChooseFolderButton, Field, RatingSelect, Select, TitleDescriptionFields, smallButton } from '../common/FormFields'
import { t, tagLabel } from '../../i18n'
import type { NewWallpaperState } from './useNewWallpaper'
import { fileSrc } from '@shared/fileSrc'

export function FileSummary({ draft }: { draft: NewWallpaperDraft }) {
  const facts = [
    t(draft.kind === 'video' ? 'create.kindVideo' : 'create.kindImage'),
    draft.width && draft.height ? `${draft.width} x ${draft.height}` : null,
    formatFileSize(draft.size)
  ]
  return (
    <p className="truncate text-xs text-gray-500" title={draft.fileName}>
      {draft.fileName} - {facts.filter(Boolean).join(', ')}
    </p>
  )
}

export function PreviewPicker({ state }: { state: NewWallpaperState }) {
  const { busy, choose, capture } = state
  const preview = state.draft?.preview
  const lweInstalled = useLweInstalled()
  const [over, setOver] = useState(false)

  function drop(e: DragEvent) {
    e.preventDefault()
    // or the picture would also be queued as a new wallpaper
    e.stopPropagation()
    setOver(false)
    const file = e.dataTransfer.files[0]
    // a picture dragged from a web page has no path, and choosing without one opens the file dialog
    const picture = file && window.electronAPI.newWallpaper.pathForFile(file)
    if (picture) choose(picture)
  }

  return (
    <div className="space-y-1">
      <span className="text-xs text-gray-400">{t('create.preview')}</span>
      <div className="flex gap-3">
        <div
          data-testid="preview-drop"
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => { setOver(false) }}
          onDrop={drop}
          className={clsx(
            'flex h-40 w-40 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dashed bg-sunken',
            over ? 'border-accent-500' : 'border-fg/10'
          )}
        >
          {busy === 'capture' || busy === 'pick' ? (
            <Loader2 size={20} className="animate-spin text-gray-400" />
          ) : preview ? (
            <img src={fileSrc(preview)} alt={t('create.preview')} className="h-full w-full object-cover" />
          ) : (
            <span className="px-2 text-center text-xs text-gray-500">{t('create.noPreview')}</span>
          )}
        </div>
        <div className="flex flex-col items-start gap-2">
          <button onClick={capture} disabled={!!busy || !lweInstalled} title={t('thumb.captureHint')} className={smallButton}>
            <Camera size={14} /> {busy === 'capture' ? t('thumb.capturing') : t('thumb.capture')}
          </button>
          <button onClick={() => { choose() }} disabled={!!busy} className={smallButton}>
            <ImagePlus size={14} /> {t('thumb.choose')}
          </button>
          <p className="text-[11px] text-gray-500">{t('create.previewHint')}</p>
        </div>
      </div>
    </div>
  )
}

function GenrePicker({ selected, onChange }: { selected: string[]; onChange: (genres: string[]) => void }) {
  return (
    <div className="space-y-1">
      <span className="text-xs text-gray-400">{t('create.genres')}</span>
      <div className="flex flex-wrap gap-1">
        {WE_GENRES.map((tag) => {
          const on = selected.includes(tag)
          return (
            <button
              key={tag}
              aria-pressed={on}
              onClick={() => { onChange(toggle(selected, tag)) }}
              className={clsx('rounded px-2 py-0.5 text-xs', on ? 'bg-accent-600 text-white' : 'bg-fg/5 text-gray-400 hover:bg-fg/10')}
            >
              {tagLabel(tag)}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function ProjectFields({ state }: { state: NewWallpaperState }) {
  const { form, change, destination } = state
  return (
    <>
      <TitleDescriptionFields title={form.title} description={form.description} rows={3} onChange={change} />
      <GenrePicker selected={form.genres} onChange={(genres) => { change({ genres }) }} />
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('publish.rating')}>
          <RatingSelect value={form.rating} onChange={(rating) => { change({ rating }) }} />
        </Field>
        <Field label={t('create.schemeColor')}>
          <input
            type="color"
            value={form.schemeColor}
            onChange={(e) => { change({ schemeColor: e.target.value }) }}
            className="h-8 w-full cursor-pointer rounded-lg bg-fg/5"
          />
        </Field>
      </div>
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Field label={t('create.library')}>
            <Select value={destination.value} onChange={destination.select}>
              {!destination.value && <option value="" disabled>{t('create.pickLibrary')}</option>}
              {destination.libraries.map((library) => (
                <option key={library.path} value={library.path} title={library.path}>{library.name}</option>
              ))}
            </Select>
          </Field>
        </div>
        <ChooseFolderButton onClick={() => void destination.pickFolder()} />
      </div>
      <p className="truncate text-[11px] text-gray-500" title={destination.value}>{destination.value}</p>
    </>
  )
}

export function CreatedNote({ folder, onPublish }: { folder: string; onPublish: () => void }) {
  return (
    <div className="space-y-2 rounded-lg bg-green-500/10 p-3 text-sm text-green-200">
      <p className="flex items-center gap-2">
        <CheckCircle2 size={16} /> {t('create.done')}
      </p>
      <p className="break-all text-xs text-gray-400">{folder}</p>
      <p className="text-xs text-gray-300">{t('create.publishHint')}</p>
      <button onClick={onPublish} className={smallButton}>
        <Upload size={14} /> {t('publish.action')}
      </button>
    </div>
  )
}
