import { useQueryClient } from '@tanstack/react-query'
import { Loader2, Lock, LockOpen } from 'lucide-react'
import type { MessageKey } from '@shared/i18n'
import { ipcMessage } from '@shared/ipcError'
import type { WorkshopLockKind } from '@shared/types'
import { useToast } from '../common/Toast'
import { useBusy } from '../../hooks/useBusy'
import { useWorkshopLock } from '../../hooks/useWorkshopLock'
import { t } from '../../i18n'
import NoticeBar from './NoticeBar'

const MESSAGES: Record<WorkshopLockKind, MessageKey> = {
  subscribe: 'workshopLock.notice.subscribe',
  unsubscribe: 'workshopLock.notice.unsubscribe',
  repair: 'workshopLock.notice.repair',
  remove: 'workshopLock.notice.remove'
}

export default function WorkshopLockNotice() {
  const state = useWorkshopLock()
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const [unlocking, runUnlock] = useBusy()

  if (!state?.locked || state.pending.length === 0) return null
  const [first] = state.pending
  const message = state.pending.length === 1
    ? t(MESSAGES[first.kind], { title: first.title })
    : t('workshopLock.noticeMany', { count: state.pending.length })

  function unlock() {
    return runUnlock(async () => {
      try {
        const next = await window.electronAPI.workshopLock.unlock()
        showToast(next.error ?? t('workshopLock.unlocked'), { warning: !!next.error, durationMs: next.error ? 8000 : 2000 })
      } catch (err) {
        showToast(ipcMessage(err), { warning: true, durationMs: 8000 })
      } finally {
        void queryClient.invalidateQueries({ queryKey: ['library'] })
      }
    })
  }

  const unlockButton = (
    <button
      onClick={() => void unlock()}
      disabled={unlocking}
      className="flex shrink-0 items-center gap-1.5 rounded bg-accent-600 px-3 py-1 text-xs font-medium text-white hover:bg-accent-500 disabled:opacity-50"
    >
      {unlocking ? <Loader2 size={12} className="animate-spin" /> : <LockOpen size={12} />}
      {t('workshopLock.notice.unlock')}
    </button>
  )

  return (
    <NoticeBar
      icon={<Lock size={16} className="shrink-0 text-amber-400" />}
      action={unlockButton}
      onDismiss={() => void window.electronAPI.workshopLock.dismiss()}
      dismissTitle={t('workshopLock.notice.keep')}
    >
      {message}
    </NoticeBar>
  )
}
