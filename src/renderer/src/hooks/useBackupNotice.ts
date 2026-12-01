import { createStore } from './externalStore'
import { backupSummary } from '../utils/wallpaper'

type BackupResult = Parameters<typeof backupSummary>[0]

interface BackupNoticeState {
  notice: { kind: 'done' | 'verified' | 'failed'; detail: string } | null
}

const store = createStore<BackupNoticeState>({ notice: null })

export function showBackupNotice(result: BackupResult) {
  const kind = result.failed > 0 ? 'failed' : result.backedUp > 0 ? 'done' : result.alreadyBackedUp > 0 ? 'verified' : null
  if (!kind) return
  store.update({ notice: { kind, detail: kind === 'verified' && result.unsubscribed === 0 ? '' : `${backupSummary(result)}.` } })
}

export function showSingleBackupNotice(result: { alreadyBackedUp: boolean; unsubscribed: boolean }) {
  showBackupNotice({
    backedUp: result.alreadyBackedUp ? 0 : 1,
    alreadyBackedUp: result.alreadyBackedUp ? 1 : 0,
    failed: 0,
    unsubscribed: result.unsubscribed ? 1 : 0
  })
}

export function dismissBackupNotice() {
  store.update({ notice: null })
}

export const useBackupNotice = store.use
