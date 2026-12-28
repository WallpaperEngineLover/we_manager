import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Play } from 'lucide-react'
import type { ScheduleRule, ScheduleTrigger } from '@shared/types'
import { ipcMessage } from '@shared/ipcError'
import { nextFireTime, parseTime } from '@shared/schedule'
import { useDescribeAction } from './ActionPicker'
import { RuleDraftArea, RuleIconButton, RuleRow, enabledNow, reportActionProblem } from './RuleParts'
import { TriggerEditor, describeTrigger } from './ScheduleTriggerEditor'
import { WARNING, useToast } from '../common/Toast'
import { t, currentLanguage } from '../../i18n'
import { SectionTitle } from './SettingsCard'

type Draft = Omit<ScheduleRule, 'id'> & { id?: string }

const EMPTY_DRAFT: Draft = {
  name: '',
  enabled: true,
  trigger: { type: 'time', time: '08:00', days: [] },
  action: { type: 'stop' },
  screen: '*'
}

const currentTime = (): Date => new Date()

// ticks on the full minute, so the "next" times stay right while the page is open
function useMinuteClock() {
  const [now, setNow] = useState(currentTime)
  useEffect(() => {
    let id: ReturnType<typeof setInterval>
    const first = setTimeout(() => {
      setNow(currentTime())
      id = setInterval(() => { setNow(currentTime()) }, 60_000)
    }, 60_000 - (Date.now() % 60_000))
    return () => {
      clearTimeout(first)
      clearInterval(id)
    }
  }, [])
  return [now, setNow] as const
}

export default function ScheduleSettings() {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const describeAction = useDescribeAction()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [now, setNow] = useMinuteClock()

  const { data: rules = [] } = useQuery({
    queryKey: ['schedule'],
    queryFn: () => window.electronAPI.schedule.getAll()
  })
  function refresh() {
    setNow(currentTime())
    void queryClient.invalidateQueries({ queryKey: ['schedule'] })
  }

  async function save() {
    if (!draft) return
    if (draft.trigger.type === 'time' && !parseTime(draft.trigger.time)) {
      showToast(t('schedule.badTime'), { warning: true })
      return
    }
    if (reportActionProblem(draft.action, showToast)) return
    await window.electronAPI.schedule.save({ ...draft, enabled: enabledNow(rules, draft), name: draft.name.trim() || describeAction(draft.action) })
    setDraft(null)
    refresh()
  }

  async function toggle(rule: ScheduleRule) {
    await window.electronAPI.schedule.save({ ...rule, enabled: !rule.enabled })
    refresh()
  }

  async function remove(id: string) {
    await window.electronAPI.schedule.delete(id)
    setDraft((d) => (d?.id === id ? null : d))
    refresh()
  }

  async function runNow(rule: ScheduleRule) {
    try {
      await window.electronAPI.schedule.run(rule.id)
    } catch (err) {
      showToast(ipcMessage(err), WARNING)
    }
  }

  function setTrigger(trigger: ScheduleTrigger) {
    setDraft((d) => (d ? { ...d, trigger } : d))
  }

  return (
    <div>
      <SectionTitle title={t('schedule.title')} hint={t('schedule.description')} />

      <div className="mt-3 space-y-1.5">
        {rules.map((rule) => {
          const next = rule.enabled && rule.trigger.type === 'time' ? nextFireTime(rule, now) : null
          return (
            <RuleRow
              key={rule.id}
              enabled={rule.enabled}
              onToggle={() => void toggle(rule)}
              name={rule.name}
              condition={describeTrigger(rule.trigger)}
              action={rule.action}
              screen={rule.screen}
              suffix={next && t('schedule.next', { time: next.toLocaleString(currentLanguage(), { weekday: 'short', hour: '2-digit', minute: '2-digit' }) })}
              extraButtons={
                <RuleIconButton title={t('schedule.runNow')} onClick={() => void runNow(rule)}>
                  <Play size={13} />
                </RuleIconButton>
              }
              onEdit={() => { setDraft(rule) }}
              onDelete={() => void remove(rule.id)}
            />
          )
        })}
      </div>

      <RuleDraftArea
        draft={draft}
        addLabel={t('schedule.add')}
        onAdd={() => { setDraft(EMPTY_DRAFT) }}
        onDraft={setDraft}
        onSave={() => void save()}
        fields={draft && <TriggerEditor trigger={draft.trigger} onChange={setTrigger} />}
      />
    </div>
  )
}
