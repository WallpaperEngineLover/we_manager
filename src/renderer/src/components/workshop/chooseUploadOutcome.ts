import type { EditUploadResult } from '@shared/editorCommand'
import { t } from '../../i18n'

export interface UploadOutcome {
  close: boolean
  note: string
  error: string
}

export function uploadOutcome(result: EditUploadResult, title: string): UploadOutcome {
  if (result.ok) return { close: true, note: '', error: '' }
  if (result.status === 'downloading') return { close: false, note: t('chooseUpload.downloading', { title }), error: '' }
  if (result.status === 'locked') return { close: false, note: '', error: t('chooseUpload.locked', { title }) }
  if (result.status === 'no-editor') return { close: false, note: '', error: t('chooseUpload.noEditor') }
  return { close: false, note: '', error: t('chooseUpload.failed', { title, error: result.error ?? '' }) }
}
