import { useEffect, useState } from 'react'
import type { BackupProgressEvent } from '@shared/types'
import { WARNING, useToast } from '../common/Toast'
import { progressVerb } from '../../utils/wallpaper'
import { t } from '../../i18n'

export type BackupProgress = { percentage: number; status: 'copying' | 'verifying'; action?: BackupProgressEvent['action'] }

export function useBackupProgress(taskRunning: boolean) {
  const { showToast } = useToast()
  const [backupProgress, setBackupProgress] = useState<Map<string, BackupProgress>>(new Map())
  const [lingeringProgress, setLingeringProgress] = useState<string | null>(null)

  useEffect(() => {
    return window.electronAPI.on.backupProgress((progress) => {
      setBackupProgress((prev) => {
        const next = new Map(prev)
        if (progress.status === 'copying' || progress.status === 'verifying') {
          next.set(progress.itemId, { percentage: progress.percentage, status: progress.status, action: progress.action })
        } else {
          next.delete(progress.itemId)
        }
        return next
      })
      if (progress.status === 'error') {
        const key = progress.action === 'copy' ? 'transfer.copyFailed' : progress.action === 'move' ? 'transfer.moveFailed' : 'backup.failed'
        showToast(t(key, { error: progress.message ?? t('backup.verificationError') }), WARNING)
      }
    })
  }, [showToast])

  const items = Array.from(backupProgress.values())
  const liveProgress =
    items.length > 0
      ? t(items.some((p) => p.status === 'verifying') ? 'backup.liveProgressVerifying' : 'backup.liveProgress', {
          verb: progressVerb(items),
          count: items.length,
          percent: Math.round(items.reduce((sum, p) => sum + p.percentage, 0) / items.length)
        })
      : null
  if (liveProgress && liveProgress !== lingeringProgress) setLingeringProgress(liveProgress)

  useEffect(() => {
    if (liveProgress || taskRunning) return
    const timer = setTimeout(() => { setLingeringProgress(null) }, 1500)
    return () => { clearTimeout(timer) }
  }, [liveProgress, taskRunning])

  return { backupProgress, liveProgress, lingeringProgress, clearLingering: () => { setLingeringProgress(null) } }
}
