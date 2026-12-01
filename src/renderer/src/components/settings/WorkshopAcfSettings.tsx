import { useState } from 'react'
import { Eraser, Loader2, SearchCheck } from 'lucide-react'
import type { StaleAcfClearResult, StaleAcfReport } from '@shared/types'
import SettingsCard from './SettingsCard'
import { t } from '../../i18n'

export default function WorkshopAcfSettings() {
  const [report, setReport] = useState<StaleAcfReport | null>(null)
  const [cleared, setCleared] = useState<StaleAcfClearResult | null>(null)
  const [working, setWorking] = useState<'check' | 'clear' | null>(null)
  const api = window.electronAPI.workshopAcf

  async function check() {
    setWorking('check')
    setCleared(null)
    try {
      setReport(await api.check())
    } finally {
      setWorking(null)
    }
  }

  async function clear() {
    setWorking('clear')
    try {
      const result = await api.clear()
      setCleared(result)
      if (result.status === 'done') setReport(null)
    } finally {
      setWorking(null)
    }
  }

  const stale = report?.status === 'ok' ? report.stale : []

  return (
    <SettingsCard title={t('workshopAcf.title')} hint={t('workshopAcf.hint')}>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <button
          onClick={() => void check()}
          disabled={working !== null}
          className="flex items-center gap-2 rounded-lg bg-fg/5 px-3 py-1.5 text-sm text-gray-300 hover:bg-fg/10 disabled:opacity-50"
        >
          {working === 'check' ? <Loader2 size={14} className="animate-spin" /> : <SearchCheck size={14} />}
          {t('workshopAcf.check')}
        </button>
        {stale.length > 0 && (
          <button
            onClick={() => void clear()}
            disabled={working !== null}
            className="flex items-center gap-2 rounded-lg bg-fg/5 px-3 py-1.5 text-sm text-gray-300 hover:bg-fg/10 disabled:opacity-50"
          >
            {working === 'clear' ? <Loader2 size={14} className="animate-spin" /> : <Eraser size={14} />}
            {t('workshopAcf.clear')}
          </button>
        )}
      </div>

      {report?.status === 'ok' && stale.length === 0 && (
        <p className="mt-2 text-xs text-green-400">{t('workshopAcf.clean', { count: report.listed })}</p>
      )}
      {stale.length > 0 && (
        <div className="mt-2">
          <p className="text-xs text-amber-400">{t('workshopAcf.found', { count: stale.length })}</p>
          <ul className="mt-1 max-h-32 overflow-y-auto text-xs text-gray-500">
            {stale.map((item) => (
              <li key={item.id}>
                {item.id}
                {item.title ? ` - ${item.title}` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
      {report?.status === 'needsSteam' && <p className="mt-2 text-xs text-amber-400">{t('workshopAcf.needsSteam')}</p>}
      {report?.status === 'noFile' && <p className="mt-2 text-xs text-gray-500">{t('workshopAcf.noFile')}</p>}
      {report?.status === 'standalone' && <p className="mt-2 text-xs text-gray-500">{t('workshopAcf.standalone')}</p>}
      {report?.status === 'error' && <p className="mt-2 text-xs text-red-400">{report.error}</p>}

      {cleared?.status === 'steamRunning' && <p className="mt-2 text-xs text-amber-400">{t('workshopAcf.steamRunning')}</p>}
      {cleared?.status === 'nothing' && <p className="mt-2 text-xs text-gray-500">{t('workshopAcf.nothing')}</p>}
      {cleared?.status === 'done' && (
        <p className="mt-2 text-xs text-green-400">
          {t('workshopAcf.done', { count: cleared.removed, backup: cleared.backup ?? '' })}
        </p>
      )}
      {cleared?.status === 'error' && <p className="mt-2 text-xs text-red-400">{cleared.error}</p>}
    </SettingsCard>
  )
}
