import { Loader2 } from 'lucide-react'
import { ENCODER_LABELS, type OptimizeProgress, type OptimizeResult, type VideoToolsStatus } from '@shared/video-tools'
import { formatFileSize } from '../../utils/format'
import { t } from '../../i18n'
import { ProgressBar } from './GridCard'
import type { OptimizePhase } from '../../utils/optimizePlan'

const WARNING_BOX = 'rounded-lg bg-amber-500/10 p-3 text-xs text-amber-300'
const DOWNLOAD_BUTTON = 'mt-2 rounded-lg bg-accent-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-500'
const PLAIN_BUTTON = 'rounded-lg bg-fg/5 px-4 py-2 text-sm text-gray-300 hover:bg-fg/10'
const PRIMARY_BUTTON = 'rounded-lg bg-accent-600 px-4 py-2 text-sm font-medium text-white hover:bg-accent-500'

interface NoticeProps {
  phase: OptimizePhase
  status: VideoToolsStatus | null
  error: string
  noEncoder: boolean
  downloading: boolean
  progress: OptimizeProgress | null
  onDownload: () => void
}

export function OptimizeNotices({ phase, status, error, noEncoder, downloading, progress, onDownload }: NoticeProps) {
  const wrong = status?.wrong ?? []
  return (
    <>
      {status && wrong.length > 0 && phase !== 'running' && !downloading && (
        <div className={WARNING_BOX}>
          {wrong.map((w) => (
            <p key={`${w.source}-${w.encoder}`}>
              {t('optimize.wrongEncoder', {
                encoder: ENCODER_LABELS[w.encoder],
                source: t(w.source === 'system' ? 'optimize.srcSystem' : 'optimize.srcDownloaded')
              })}
            </p>
          ))}
          <p className="mt-1 text-amber-300/80">{t('optimize.wrongEncoderHint')}</p>
          {status.canDownload && !status.downloaded && wrong.some((w) => w.source === 'system') && (
            <button onClick={onDownload} className={DOWNLOAD_BUTTON}>
              {t('optimize.tryDownloaded')}
            </button>
          )}
        </div>
      )}

      {(noEncoder || phase === 'error') && !downloading && (
        <div className={WARNING_BOX}>
          <p>{phase === 'error' ? error : t('optimize.noEncoder')}</p>
          {status?.canDownload && !status.downloaded && (
            <button onClick={onDownload} className={DOWNLOAD_BUTTON}>
              {t('optimize.download')}
            </button>
          )}
        </div>
      )}

      {downloading && (
        <div className="space-y-1">
          <p className="text-xs text-gray-400">{progress?.message ?? t('optimize.checking')}</p>
          <ProgressBar percentage={progress?.percentage ?? 0} className="h-1.5 rounded bg-fg/10" />
        </div>
      )}
    </>
  )
}

export function OptimizeRunning({ progress }: { progress: OptimizeProgress | null }) {
  return (
    <div className="space-y-2 py-4">
      <p className="flex items-center gap-2 text-sm text-gray-300">
        <Loader2 size={14} className="animate-spin" /> {t('optimize.encoding', { percent: progress?.percentage ?? 0 })}
      </p>
      <ProgressBar percentage={progress?.percentage ?? 0} className="h-1.5 rounded bg-fg/10" />
    </div>
  )
}

export function resultGrew(result: OptimizeResult | null): boolean {
  return !!result && result.newSize >= result.originalSize
}

export function OptimizeReview({ result, error }: { result: OptimizeResult; error: string }) {
  const grew = resultGrew(result)
  const delta = Math.abs(result.newSize - result.originalSize)
  const percent = result.originalSize > 0 ? Math.round((delta / result.originalSize) * 100) : 0
  const sizes = { size: formatFileSize(delta) ?? '', percent }
  return (
    <div className="space-y-2 py-2">
      <p className="text-sm text-gray-200">
        {formatFileSize(result.originalSize)} {'->'} {formatFileSize(result.newSize)}
      </p>
      {error && <p className="text-xs text-red-400">{error}</p>}
      {result.skipped.length > 0 && (
        <p className="text-xs text-amber-300">
          {t('optimize.skipped', {
            skipped: result.skipped.map((e) => ENCODER_LABELS[e]).join(', '),
            used: result.encoder ? ENCODER_LABELS[result.encoder] : ''
          })}
        </p>
      )}
      <p className={`text-xs ${grew ? 'text-red-300' : 'text-green-300'}`}>
        {grew ? t('optimize.bigger', sizes) : t('optimize.smaller', sizes)}
      </p>
    </div>
  )
}

interface FooterProps {
  phase: OptimizePhase
  grew: boolean
  finishing: boolean
  canStart: boolean
  onBackground: () => void
  onCancel: () => void
  onFinish: (keep: boolean) => void
  onClose: () => void
  onStart: () => void
}

export function OptimizeFooter({ phase, grew, finishing, canStart, onBackground, onCancel, onFinish, onClose, onStart }: FooterProps) {
  return (
    <div className="flex justify-end gap-2 border-t border-fg/5 px-4 py-3">
      {phase === 'running' && (
        <>
          <button onClick={onBackground} className={PLAIN_BUTTON}>
            {t('optimize.background')}
          </button>
          <button onClick={onCancel} className={PLAIN_BUTTON}>
            {t('common.cancel')}
          </button>
        </>
      )}
      {phase === 'review' && (
        <>
          <button onClick={() => { onFinish(false) }} disabled={finishing} className={grew ? PRIMARY_BUTTON : PLAIN_BUTTON}>
            {t('optimize.discard')}
          </button>
          <button onClick={() => { onFinish(true) }} disabled={finishing} className={grew ? PLAIN_BUTTON : PRIMARY_BUTTON}>
            {grew ? t('optimize.keepAnyway') : t('optimize.keep')}
          </button>
        </>
      )}
      {(phase === 'ready' || phase === 'error' || phase === 'loading') && (
        <>
          <button onClick={onClose} className={PLAIN_BUTTON}>
            {t('common.close')}
          </button>
          {phase === 'ready' && (
            <button onClick={onStart} disabled={!canStart} className={`${PRIMARY_BUTTON} disabled:opacity-50`}>
              {t('optimize.start')}
            </button>
          )}
        </>
      )}
    </div>
  )
}
