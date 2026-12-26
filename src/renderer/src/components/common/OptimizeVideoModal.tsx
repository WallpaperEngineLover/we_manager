import { Loader2 } from 'lucide-react'
import { formatVideoTimeExact } from '@shared/videoTrim'
import { createOpenable } from '../../hooks/createOpenable'
import { formatFileSize } from '../../utils/format'
import { t } from '../../i18n'
import { PopupFrame } from './ModalFrame'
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
    <PopupFrame title={t('optimize.title')} onClose={session.close} className="max-h-full max-w-xl">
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
    </PopupFrame>
  )
}
