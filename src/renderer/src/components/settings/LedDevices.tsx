import { useState } from 'react'
import { Loader2, Search } from 'lucide-react'
import type { LedDeviceMode, LedSettings } from '@shared/types'
import { useBusy } from '../../hooks/useBusy'
import { compactInputClass } from '../common/inputClass'
import { t } from '../../i18n'

type Devices = LedSettings['devices']

interface Props {
  server: string
  devices: Devices
  /** the wallpaper's colors go through the engine, which has to know the choice */
  needsEngine: boolean
  onChange: (devices: Devices) => void
}

export default function LedDevices({ server, devices, needsEngine, onChange }: Props) {
  const [found, setFound] = useState<string[] | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [searching, run] = useBusy()
  const names = [...new Set([...Object.keys(devices), ...(found ?? [])])].sort((a, b) => a.localeCompare(b))

  async function find() {
    setNote(null)
    try {
      const list = await window.electronAPI.config.listLedDevices(server)
      setFound(list.names)
      if (needsEngine && !list.supported) setNote(t('settings.ledsOldEngine'))
      else if (list.names.length === 0) setNote(t('settings.ledsNoDevices'))
    } catch {
      setNote(t('settings.ledsNoServer', { server }))
    }
  }

  function choose(name: string, mode: LedDeviceMode | '') {
    const { [name]: _before, ...others } = devices
    onChange(mode ? { ...others, [name]: mode } : others)
  }

  return (
    <div>
      <span className="mb-1 block text-xs text-gray-400">{t('settings.ledsDevices')}</span>
      <p className="mb-2 text-xs text-gray-600">{t('settings.ledsDevicesHint')}</p>
      <div className="space-y-2">
        {names.map((name) => (
          <label key={name} className="flex items-center gap-3 text-sm text-gray-300">
            <span className="min-w-0 flex-1 truncate" title={name}>{name}</span>
            <select value={devices[name] ?? ''} onChange={(e) => { choose(name, e.target.value as LedDeviceMode | '') }} className={compactInputClass}>
              <option value="">{t(needsEngine ? 'settings.ledsDeviceOn' : 'settings.ledsDeviceLit')}</option>
              <option value="off">{t('settings.ledsDeviceOff')}</option>
              <option value="skip">{t('settings.ledsDeviceSkip')}</option>
            </select>
          </label>
        ))}
        <button
          onClick={() => void run(find)}
          disabled={searching}
          className="flex items-center gap-2 rounded-lg bg-fg/5 px-3 py-1.5 text-sm text-gray-300 hover:bg-fg/10 disabled:opacity-50"
        >
          {searching ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
          {t('settings.ledsFind')}
        </button>
        {note && <p className="text-xs text-amber-400">{note}</p>}
      </div>
    </div>
  )
}
