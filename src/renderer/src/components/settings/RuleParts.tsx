import type { ReactNode } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import clsx from 'clsx'
import type { ScheduleAction } from '@shared/types'
import ActionPicker, { actionProblem, useDescribeAction } from './ActionPicker'
import { ToolbarButton } from '../common/GridControls'
import PrimaryButton from '../common/PrimaryButton'
import type { useToast } from '../common/Toast'
import { inputClass } from '../common/inputClass'
import { useDisplayTargets } from '../../hooks/useDisplayTargets'
import { screenLabel } from '../../utils/screens'
import { t } from '../../i18n'

interface RuleRowProps {
  enabled: boolean
  onToggle: () => void
  name: ReactNode
  condition: string
  action: ScheduleAction
  screen: string
  suffix?: string | null
  extraButtons?: ReactNode
  onEdit: () => void
  onDelete: () => void
}

export function RuleRow({ enabled, onToggle, name, condition, action, screen, suffix, extraButtons, onEdit, onDelete }: RuleRowProps) {
  const describeAction = useDescribeAction()
  const { perScreen } = useDisplayTargets()
  return (
    <div className={clsx('flex items-center gap-2 rounded-lg bg-fg/5 px-3 py-2', !enabled && 'opacity-50')}>
      <input type="checkbox" checked={enabled} onChange={onToggle} className="accent-accent-500" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm text-gray-200">{name}</p>
        <p className="truncate text-xs text-gray-500">
          {condition} · {describeAction(action)}
          {perScreen && action.type !== 'profile' && ` · ${screenLabel(screen)}`}
          {suffix && ` · ${suffix}`}
        </p>
      </div>
      {extraButtons}
      <RuleIconButton onClick={onEdit} title={t('common.edit')}>
        <Pencil size={13} />
      </RuleIconButton>
      <RuleIconButton onClick={onDelete} title={t('common.delete')} danger>
        <Trash2 size={13} />
      </RuleIconButton>
    </div>
  )
}

export function RuleIconButton({ title, danger = false, onClick, children }: { title: string; danger?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button onClick={onClick} title={title} className={clsx('rounded p-1 text-gray-500', danger ? 'hover:text-red-400' : 'hover:text-gray-200')}>
      {children}
    </button>
  )
}

export function AddRuleButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <ToolbarButton onClick={onClick} icon={<Plus size={14} />} className="mt-2">
      {label}
    </ToolbarButton>
  )
}

interface RuleEditorProps {
  name: string
  action: ScheduleAction
  screen: string
  onChange: (patch: { name?: string; action?: ScheduleAction; screen?: string }) => void
  onSave: () => void
  onCancel: () => void
  children: ReactNode
  footer?: ReactNode
}

export function RuleEditor({ name, action, screen, onChange, onSave, onCancel, children, footer }: RuleEditorProps) {
  return (
    <div className="mt-2 space-y-3 rounded-lg border border-fg/10 p-3">
      <input
        value={name}
        onChange={(e) => { onChange({ name: e.target.value }) }}
        placeholder={t('schedule.namePlaceholder')}
        className={`${inputClass} w-full`}
      />

      {children}

      <ActionPicker
        action={action}
        screen={screen}
        onAction={(next) => { onChange({ action: next }) }}
        onScreen={(next) => { onChange({ screen: next }) }}
      />

      {footer}

      <div className="flex gap-2">
        <PrimaryButton onClick={onSave}>{t('common.save')}</PrimaryButton>
        <button onClick={onCancel} className="rounded-lg bg-fg/5 px-4 py-2 text-sm text-gray-300 hover:bg-fg/10">
          {t('common.cancel')}
        </button>
      </div>
    </div>
  )
}

interface RuleDraftBase {
  name: string
  action: ScheduleAction
  screen: string
}

export function RuleDraftArea<D extends RuleDraftBase>({
  draft,
  addLabel,
  onAdd,
  onDraft,
  onSave,
  fields,
  footer
}: {
  draft: D | null
  addLabel: string
  onAdd: () => void
  onDraft: (next: D | null) => void
  onSave: () => void
  fields: ReactNode
  footer?: ReactNode
}) {
  if (!draft) return <AddRuleButton label={addLabel} onClick={onAdd} />
  return (
    <RuleEditor
      name={draft.name}
      action={draft.action}
      screen={draft.screen}
      onChange={(patch) => { onDraft({ ...draft, ...patch }) }}
      onSave={onSave}
      onCancel={() => { onDraft(null) }}
      footer={footer}
    >
      {fields}
    </RuleEditor>
  )
}

/** The switch in the list works while the rule is being edited, the draft only knows how it was before */
export function enabledNow(rules: { id: string; enabled: boolean }[], draft: { id?: string; enabled: boolean }): boolean {
  return rules.find((rule) => rule.id === draft.id)?.enabled ?? draft.enabled
}

export function reportActionProblem(action: ScheduleAction, showToast: ReturnType<typeof useToast>['showToast']): boolean {
  const problem = actionProblem(action)
  if (!problem) return false
  showToast(t(problem), { warning: true })
  return true
}
