import { useQueryClient } from '@tanstack/react-query'
import { Loader2, Lock, LockOpen } from 'lucide-react'
import ToggleRow from '../common/ToggleRow'
import { useBusy } from '../../hooks/useBusy'
import { useWorkshopLock } from '../../hooks/useWorkshopLock'
import { t } from '../../i18n'
import { SectionTitle } from './SettingsCard'

export default function WorkshopLockSettings() {
  const state = useWorkshopLock()
  const queryClient = useQueryClient()
  const [working, runBusy] = useBusy()

  if (!state?.supported) return null

  async function run(action: () => Promise<unknown>) {
    try {
      await runBusy(action)
    } finally {
      void queryClient.invalidateQueries({ queryKey: ['library'] })
    }
  }

  const api = window.electronAPI.workshopLock
  const inProgress = working || state.busy

  return (
    <div>
      <SectionTitle title={t('workshopLock.title')} hint={t('workshopLock.hint')} />

      <ToggleRow on={state.enabled} disabled={inProgress} onToggle={() => void run(() => api.setEnabled(!state.enabled))}>
        <span className="flex items-center gap-2 text-sm text-gray-300">
          <Lock size={16} />
          {t('workshopLock.enable')}
        </span>
      </ToggleRow>

      {state.enabled && (
        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
          <span className={state.locked ? 'text-green-400' : 'text-amber-400'}>
            {inProgress ? t('workshopLock.working') : state.locked ? t('workshopLock.statusLocked') : t('workshopLock.statusUnlocked')}
          </span>
          <button
            onClick={() => void run(state.locked ? api.unlock : api.lock)}
            disabled={inProgress}
            className="flex items-center gap-2 rounded-lg bg-fg/5 px-3 py-1.5 text-sm text-gray-300 hover:bg-fg/10 disabled:opacity-50"
          >
            {inProgress ? <Loader2 size={14} className="animate-spin" /> : state.locked ? <LockOpen size={14} /> : <Lock size={14} />}
            {state.locked ? t('workshopLock.unlockNow') : t('workshopLock.lockNow')}
          </button>
        </div>
      )}
      {state.error && <p className="mt-2 text-xs text-red-400">{state.error}</p>}
    </div>
  )
}
