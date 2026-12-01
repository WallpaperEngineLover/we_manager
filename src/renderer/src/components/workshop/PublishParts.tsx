import type { ReactNode } from 'react'
import { ExternalLink, FolderOpen, Loader2 } from 'lucide-react'
import { ALL_RESOLUTION_TAGS } from '@shared/resolutions'
import {
  RATING_TAGS,
  percentOf,
  type PublishInspection,
  type PublishProblem,
  type PublishProgress,
  type PublishResult,
  type PublishVisibility
} from '@shared/workshop-publish'
import type { MessageKey } from '@shared/i18n'
import { inputClass } from '../common/inputClass'
import { ProgressBar } from '../common/GridCard'
import { formatFileSize } from '../../utils/format'
import { t } from '../../i18n'

const AGREEMENT_URL = 'https://steamcommunity.com/sharedfiles/workshoplegalagreement'

export interface PublishForm {
  title: string
  description: string
  genres: string
  rating: string
  resolution: string
  visibility: PublishVisibility
  changeNote: string
}

export const EMPTY_FORM: PublishForm = {
  title: '',
  description: '',
  genres: '',
  rating: 'Everyone',
  resolution: 'Other resolution',
  visibility: 'private',
  changeNote: ''
}

const VISIBILITIES: { value: PublishVisibility; label: MessageKey }[] = [
  { value: 'private', label: 'publish.vPrivate' },
  { value: 'unlisted', label: 'publish.vUnlisted' },
  { value: 'friends', label: 'publish.vFriends' },
  { value: 'public', label: 'publish.vPublic' }
]

const problemText = (code: string, params?: Record<string, string>): string =>
  t(`publish.problem.${code}` as MessageKey, params)

const openExternal = (url: string): void => { void window.electronAPI.shell.openExternal(url) }

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs text-gray-400">{label}</span>
      {children}
    </label>
  )
}

function Select({ value, onChange, children }: { value: string; onChange: (value: string) => void; children: ReactNode }) {
  return (
    <select value={value} onChange={(e) => { onChange(e.target.value) }} className={`${inputClass} w-full`}>
      {children}
    </select>
  )
}

export function FolderPicker({ folder, looking, disabled, onChoose }: { folder?: string; looking: boolean; disabled: boolean; onChoose: () => void }) {
  return (
    <div className="space-y-1">
      <p className="text-xs text-gray-500">{t('publish.hint')}</p>
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate rounded-lg bg-fg/5 px-2 py-1.5 text-sm text-gray-300" title={folder}>
          {folder ?? t('publish.noFolder')}
        </span>
        <button
          onClick={onChoose}
          disabled={disabled}
          className="flex items-center gap-1.5 rounded-lg bg-fg/5 px-3 py-1.5 text-sm text-gray-200 hover:bg-fg/10"
        >
          <FolderOpen size={14} /> {t('publish.choose')}
        </button>
      </div>
      {looking && <Loader2 size={14} className="animate-spin text-gray-400" />}
    </div>
  )
}

export function ProblemList({ problems }: { problems: PublishProblem[] }) {
  if (problems.length === 0) return null
  return (
    <ul className="space-y-1">
      {problems.map((problem) => (
        <li key={problem.code} className={problem.level === 'error' ? 'text-xs text-red-300' : 'text-xs text-amber-300'}>
          {problemText(problem.code, problem.params)}
        </li>
      ))}
    </ul>
  )
}

export function PublishFields({
  form,
  isAsset,
  onChange
}: {
  form: PublishForm
  isAsset: boolean
  onChange: (patch: Partial<PublishForm>) => void
}) {
  return (
    <>
      <Field label={t('publish.fieldTitle')}>
        <input value={form.title} onChange={(e) => { onChange({ title: e.target.value }) }} className={`${inputClass} w-full`} />
      </Field>
      <Field label={t('publish.description')}>
        <textarea
          value={form.description}
          rows={4}
          onChange={(e) => { onChange({ description: e.target.value }) }}
          className={`${inputClass} w-full resize-y`}
        />
      </Field>
      <Field label={t('publish.genres')}>
        <input value={form.genres} onChange={(e) => { onChange({ genres: e.target.value }) }} className={`${inputClass} w-full`} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('publish.rating')}>
          <Select value={form.rating} onChange={(rating) => { onChange({ rating }) }}>
            {RATING_TAGS.map((tag) => (
              <option key={tag} value={tag}>{t(`tag.${tag}` as MessageKey)}</option>
            ))}
          </Select>
        </Field>
        {!isAsset && (
          <Field label={t('publish.resolution')}>
            <Select value={form.resolution} onChange={(resolution) => { onChange({ resolution }) }}>
              {ALL_RESOLUTION_TAGS.map((tag) => (
                <option key={tag} value={tag}>{tag}</option>
              ))}
            </Select>
          </Field>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('publish.visibility')}>
          <Select value={form.visibility} onChange={(visibility) => { onChange({ visibility: visibility as PublishVisibility }) }}>
            {VISIBILITIES.map((option) => (
              <option key={option.value} value={option.value}>{t(option.label)}</option>
            ))}
          </Select>
        </Field>
        <Field label={t('publish.changeNote')}>
          <input value={form.changeNote} onChange={(e) => { onChange({ changeNote: e.target.value }) }} className={`${inputClass} w-full`} />
        </Field>
      </div>
    </>
  )
}

export function UploadProgress({ progress }: { progress: PublishProgress | null }) {
  return (
    <div className="space-y-1">
      <p className="flex items-center gap-2 text-sm text-gray-300">
        <Loader2 size={14} className="animate-spin" />
        {progress ? t(`publish.stage.${progress.stage}` as MessageKey) : t('publish.uploading')}
        {progress && progress.total > 0 && ` ${formatFileSize(progress.done) ?? ''} / ${formatFileSize(progress.total) ?? ''}`}
      </p>
      <ProgressBar percentage={progress ? percentOf(progress) : 0} className="h-1.5 rounded-full bg-fg/10" />
    </div>
  )
}

function PublishedNote({ result }: { result: PublishResult }) {
  return (
    <div className="space-y-2 rounded-lg bg-green-500/10 p-3 text-sm text-green-200">
      <p>{t('publish.done', { id: result.itemId ?? '' })}</p>
      {result.needsAgreement && (
        <p className="text-amber-300">
          {t('publish.agreement')}{' '}
          <button className="inline-flex items-center gap-1 underline" onClick={() => { openExternal(AGREEMENT_URL) }}>
            {t('publish.openAgreement')} <ExternalLink size={12} />
          </button>
        </p>
      )}
      <button
        className="inline-flex items-center gap-1 underline"
        onClick={() => { openExternal(`steam://url/CommunityFilePage/${result.itemId}`) }}
      >
        {t('publish.openItem')} <ExternalLink size={12} />
      </button>
    </div>
  )
}

export function PublishOutcome({ result }: { result: PublishResult }) {
  if (result.ok) return <PublishedNote result={result} />
  return (
    <div className="rounded-lg bg-red-500/10 p-3 text-xs text-red-300">
      <p>{t('publish.failed', { error: result.error ?? '' })}</p>
      {result.itemId && <p className="mt-1">{t('publish.failedKept', { id: result.itemId })}</p>}
    </div>
  )
}

export function inspectionSummary(inspection: PublishInspection, tags: string[]): string {
  return t('publish.summary', { tags: tags.join(', '), size: formatFileSize(inspection.draft.totalSize) ?? '' })
}
