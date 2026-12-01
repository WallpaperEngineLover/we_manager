import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ListPlus, Loader2 } from 'lucide-react'
import { parseWorkshopIdList } from '@shared/workshopIdList'
import { isSubscribedState, useSubscriptionQueue } from '../../hooks/useSubscriptionQueue'
import { t } from '../../i18n'
import SettingsCard from './SettingsCard'

export default function SubscribeFromListSettings() {
  const queryClient = useQueryClient()
  const { entries, enqueue, clear } = useSubscriptionQueue(() => void queryClient.invalidateQueries({ queryKey: ['library'] }))
  const [text, setText] = useState('')
  const [submitted, setSubmitted] = useState<string[]>([])
  const { ids, ignored } = useMemo(() => parseWorkshopIdList(text), [text])

  const states = submitted.map((id) => entries.get(id)?.state)
  const failed = states.filter((s) => s === 'subscribe-error' || s === 'download-error').length
  const done = states.filter((s) => s === 'done').length
  const subscribed = states.filter((s) => isSubscribedState(s)).length
  const working = states.some((s) => s === 'queued' || s === 'subscribing' || s === 'download-queued' || s === 'downloading')

  function start() {
    const todo = ids.filter((id) => entries.get(id)?.state !== 'done')
    setSubmitted(ids)
    enqueue(todo)
  }

  function reset() {
    clear(submitted)
    setSubmitted([])
    setText('')
  }

  return (
    <SettingsCard title={t('subscribeList.title')} hint={t('subscribeList.hint')}>
      <textarea
        value={text}
        onChange={(e) => { setText(e.target.value) }}
        rows={5}
        spellCheck={false}
        placeholder={t('subscribeList.placeholder')}
        className="w-full resize-y rounded-lg bg-fg/5 px-3 py-2 font-mono text-xs text-gray-200 outline-none focus:ring-1 focus:ring-accent-500"
      />
      {text.trim() && (
        <p className="text-xs text-gray-500">
          {t('subscribeList.found', { found: ids.length })}
          {ignored > 0 && ` - ${t('subscribeList.ignored', { ignored })}`}
        </p>
      )}
      <div className="flex items-center gap-2">
        <button
          onClick={start}
          disabled={ids.length === 0 || working}
          className="flex items-center gap-2 rounded-lg bg-accent-600 px-4 py-2 text-sm font-medium text-white hover:bg-accent-500 disabled:opacity-50"
        >
          {working ? <Loader2 size={14} className="animate-spin" /> : <ListPlus size={14} />}
          {t('subscribeList.start')}
        </button>
        {submitted.length > 0 && !working && (
          <button onClick={reset} className="rounded-lg bg-fg/5 px-3 py-2 text-sm text-gray-300 hover:bg-fg/10">
            {t('subscribeList.clear')}
          </button>
        )}
      </div>
      {submitted.length > 0 && (
        <p className="text-xs text-gray-400">
          {t('subscribeList.progress', { subscribed, total: submitted.length, done })}
          {failed > 0 && <span className="text-red-400"> - {t('subscribeList.failed', { failed })}</span>}
        </p>
      )}
    </SettingsCard>
  )
}
