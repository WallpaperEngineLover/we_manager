import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ipcMessage } from '@shared/ipcError'
import { Camera, Play, Trash2 } from 'lucide-react'
import { useProfiles } from '../../hooks/queries'
import { useBusy } from '../../hooks/useBusy'
import { inputClass } from '../common/inputClass'
import { ToolbarButton } from '../common/GridControls'
import { WARNING, useToast } from '../common/Toast'
import { RuleIconButton } from './RuleParts'
import { t } from '../../i18n'
import { SectionTitle } from './SettingsCard'

export default function ProfileSettings() {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const profiles = useProfiles()
  const [name, setName] = useState('')
  const [saving, runSave] = useBusy()

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ['profiles'] })
  }

  async function capture() {
    if (saving) return
    const trimmed = name.trim()
    if (!trimmed) {
      showToast(t('profiles.nameFirst'), { warning: true })
      return
    }
    await runSave(async () => {
      await window.electronAPI.profiles.capture(trimmed)
      setName('')
      refresh()
    })
  }

  async function apply(id: string) {
    try {
      await window.electronAPI.profiles.apply(id)
    } catch (err) {
      showToast(ipcMessage(err), WARNING)
    }
  }

  async function remove(id: string) {
    const { disabled } = await window.electronAPI.profiles.delete(id)
    refresh()
    if (disabled > 0) {
      void queryClient.invalidateQueries({ queryKey: ['app-rules'] })
      void queryClient.invalidateQueries({ queryKey: ['app-rules-active'] })
      void queryClient.invalidateQueries({ queryKey: ['schedule'] })
      showToast(t('profiles.rulesOff'), { warning: true })
    }
  }

  return (
    <div>
      <SectionTitle title={t('profiles.title')} hint={t('profiles.description')} />

      <div className="mt-3 space-y-1.5">
        {profiles.map((profile) => (
          <div key={profile.id} className="flex items-center gap-2 rounded-lg bg-fg/5 px-3 py-2">
            <p className="min-w-0 flex-1 truncate text-sm text-gray-200">{profile.name}</p>
            <RuleIconButton onClick={() => void apply(profile.id)} title={t('profiles.apply')}>
              <Play size={13} />
            </RuleIconButton>
            <RuleIconButton onClick={() => void remove(profile.id)} title={t('common.delete')} danger>
              <Trash2 size={13} />
            </RuleIconButton>
          </div>
        ))}
      </div>

      <div className="mt-2 flex gap-2">
        <input
          value={name}
          onChange={(e) => { setName(e.target.value) }}
          onKeyDown={(e) => { if (e.key === 'Enter') void capture() }}
          placeholder={t('profiles.namePlaceholder')}
          className={`${inputClass} min-w-0 flex-1`}
        />
        <ToolbarButton onClick={() => void capture()} disabled={saving} icon={<Camera size={14} />}>
          {t('profiles.saveCurrent')}
        </ToolbarButton>
      </div>
    </div>
  )
}
