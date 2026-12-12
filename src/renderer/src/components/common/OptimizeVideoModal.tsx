import { Loader2, X } from 'lucide-react'
import { formatVideoTimeExact } from '@shared/videoTrim'
import { createOpenable } from '../../hooks/createOpenable'
import { formatFileSize } from '../../utils/format'
import { t } from '../../i18n'
import OptimizeOptionsForm from './OptimizeOptionsForm'
import { useOptimizeSession } from './useOptimizeSession'
import { OptimizeFooter, OptimizeNotices, OptimizeReview, OptimizeRunning, resultGrew } from './OptimizeVideoParts'

const { open: openOptimizeVideo, useOpened: useOptimizeVideoOpened } = createOpenable<string>('we:optimize-video')

export { openOptimizeVideo }

export function OptimizeVideoHost() {
  const [opened, close] = useOptimizeVideoOpened()
  return opened ? <OptimizeVideoModal key={opened.payload} id={opened.payload} onClose={close} /> : null
}

function OptimizeVideoModal({ id, onClose }: { id: string; onClose: () => void }) {
  const session = useOptimizeSession(id, onClose)
  const { form, phase, error, probe, trimMode, status, progress, result, downloading, finishing, choices, plan } = session
  const { info, noEncoder, canStart } = plan

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-8">
      <div role="dialog" aria-modal="true" className="flex max-h-full w-full max-w-xl flex-col rounded-xl border border-fg/10 bg-popup shadow-2xl">
        <div className="flex items-center justify-between border-b border-fg/5 px-4 py-3">
          <h3 className="text-sm font-semibold text-gray-100">{t('optimize.title')}</h3>
          <button onClick={session.close} className="rounded p-1 text-gray-500 hover:bg-fg/5 hover:text-gray-300">
            <X size={16} />
          </button>
        </div>

        <div className="space-y-3 overflow-y-auto px-4 py-3">
          {phase === 'loading' && (
            <div className="flex items-center gap-2 py-6 text-sm text-gray-400">
              <Loader2 size={14} className="animate-spin" /> {t('optimize.checking')}
            </div>
          )}

          {info && (
            <p className="text-xs text-gray-400">
              {info.codec.toUpperCase()} · {t('optimize.dimensions', { width: info.width, height: info.height })} · {t('optimize.fpsValue', { fps: Math.round(info.fps) })} · {formatVideoTimeExact(info.duration)} · {formatFileSize(info.size)}
            </p>
          )}

          <OptimizeNotices
            phase={phase}
            status={status}
            error={error}
            noEncoder={noEncoder}
            downloading={downloading}
            progress={progress}
            onDownload={() => void session.download()}
          />

          {phase === 'ready' && info && (
            <OptimizeOptionsForm form={form} plan={plan} choices={choices} error={error} probe={probe} trimMode={trimMode} status={status} />
          )}
          {phase === 'running' && <OptimizeRunning progress={progress} />}
          {phase === 'review' && result && <OptimizeReview result={result} error={error} />}
        </div>

        <OptimizeFooter
          phase={phase}
          grew={resultGrew(result)}
          finishing={finishing}
          canStart={canStart}
          onBackground={session.toBackground}
          onCancel={() => void window.electronAPI.videoTools.cancel()}
          onFinish={(keep) => void session.finish(keep)}
          onClose={session.close}
          onStart={() => void session.runJob()}
        />
      </div>
    </div>
  )
}
