import { useEffect, useState } from 'react'
import { Loader2, FileText, Undo2 } from 'lucide-react'
import { ipcMessage } from '@shared/ipcError'
import SettingsCard from './SettingsCard'
import DiagnosticsTargetModal, { type DiagnosticsChoice } from './DiagnosticsTargetModal'
import { createStore } from '../../hooks/externalStore'
import { t } from '../../i18n'

// a run goes on, and says how it ended, while another page is open
const store = createStore<{ busy: boolean; message: { text: string; error: boolean } | null }>({ busy: false, message: null })
const setMessage = (text: string, error: boolean) => { store.update({ message: { text, error } }) }

export default function DiagnosticsSettings() {
  const { busy, message } = store.use()
  const [picking, setPicking] = useState(false)
  const [resetMessage, setResetMessage] = useState<string | null>(null)

  useEffect(() => () => { if (!store.get().busy) store.update({ message: null }) }, [])

  async function collect(choice: DiagnosticsChoice | null) {
    setPicking(false)
    store.update({ busy: true, message: null })
    try {
      const result = await window.electronAPI.diagnostics.collect(choice ?? undefined)
      if (result.status === 'saved') setMessage(t('diagnostics.saved', { path: result.path }), false)
      else if (result.status === 'no-engine') setMessage(t('diagnostics.noEngine'), true)
    } catch (err) {
      setMessage(t('diagnostics.failed', { error: ipcMessage(err) }), true)
    } finally {
      store.update({ busy: false })
    }
  }

  async function resetCrashes() {
    await window.electronAPI.diagnostics.resetCrashes()
    setResetMessage(t('diagnostics.resetDone'))
  }

  return (
    <>
      <SettingsCard title={t('diagnostics.title')} hint={t('diagnostics.hint', { seconds: 20 })}>
        <button
          onClick={() => { setPicking(true) }}
          disabled={busy}
          className="flex items-center gap-2 rounded-lg bg-accent-500/15 px-4 py-2 text-sm text-accent-300 hover:bg-accent-500/25 disabled:opacity-50"
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <FileText size={14} />}
          {busy ? t('diagnostics.collecting') : t('diagnostics.collect')}
        </button>
        {message && <p className={`text-xs ${message.error ? 'text-red-400' : 'text-gray-400'}`}>{message.text}</p>}
      </SettingsCard>

      <SettingsCard title={t('diagnostics.resetCrashes')} hint={t('diagnostics.resetCrashesHint')}>
        <button
          onClick={() => void resetCrashes()}
          className="flex items-center gap-2 rounded-lg bg-fg/5 px-4 py-2 text-sm text-gray-300 hover:bg-fg/10"
        >
          <Undo2 size={14} />
          {t('diagnostics.resetCrashes')}
        </button>
        {resetMessage && <p className="text-xs text-gray-400">{resetMessage}</p>}
      </SettingsCard>
      {picking && <DiagnosticsTargetModal seconds={20} onCollect={(choice) => void collect(choice)} onClose={() => { setPicking(false) }} />}
    </>
  )
}
