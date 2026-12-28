import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Mic, RefreshCw } from 'lucide-react'
import type { EngineFlags } from '@shared/types'
import { useConfig, useEngineFlags } from '../../hooks/queries'
import { inputClass } from '../common/inputClass'
import RangeInput from '../common/RangeInput'
import { t } from '../../i18n'
import { SectionTitle } from './SettingsCard'

export default function AudioInputSettings() {
  const config = useConfig()
  const { flags, update } = useEngineFlags()
  const { data: devices = [], refetch } = useQuery({
    queryKey: ['audio-inputs'],
    queryFn: () => window.electronAPI.lwe.listAudioInputs()
  })

  const [sliding, setSliding] = useState<EngineFlags>({})

  if (!config || devices.length === 0) return null

  function commit(patch: EngineFlags) {
    setSliding(patch)
    void update(patch).catch(console.error).finally(() => { setSliding((cur) => (cur === patch ? {} : cur)) })
  }

  const device = flags.audioInput ?? 'default'
  const known = device === 'default' || devices.some((d) => d.name === device)
  const volume = sliding.audioInputVolume ?? flags.audioInputVolume ?? 50
  const threshold = sliding.audioInputThreshold ?? flags.audioInputThreshold ?? 0

  return (
    <div>
      <SectionTitle title={t('audioInput.title')} hint={t('audioInput.hint')} />

      <div className="mt-3 flex items-center gap-2">
        <Mic size={14} className="text-gray-400" />
        <select
          value={device}
          onChange={(e) => void update({ audioInput: e.target.value === 'default' ? undefined : e.target.value })}
          className={`${inputClass} min-w-0 flex-1`}
        >
          <option value="default">{t('audioInput.default')}</option>
          {!known && <option value={device}>{device}</option>}
          <optgroup label={t('audioInput.inputs')}>
            {devices.filter((d) => !d.monitor).map((d) => (
              <option key={d.name} value={d.name}>{d.description || d.name}</option>
            ))}
          </optgroup>
          <optgroup label={t('audioInput.outputs')}>
            {devices.filter((d) => d.monitor).map((d) => (
              <option key={d.name} value={d.name}>{d.description || d.name}</option>
            ))}
          </optgroup>
        </select>
        <button onClick={() => void refetch()} title={t('audioInput.refresh')} className="rounded p-1.5 text-gray-500 hover:text-gray-200">
          <RefreshCw size={13} />
        </button>
      </div>

      <div className="mt-3">
        <label className="block text-xs text-gray-400 mb-1">{t('audioInput.volume', { value: volume })}</label>
        <div className="w-56">
          <RangeInput
            min={0}
            max={100}
            value={volume}
            onLive={(v) => { setSliding({ audioInputVolume: v }) }}
            onCommit={(v) => { commit({ audioInputVolume: v }) }}
          />
        </div>
      </div>

      <div className="mt-3">
        <label className="block text-xs text-gray-400 mb-1">{t('audioInput.threshold', { value: threshold })}</label>
        <div className="w-56">
          <RangeInput
            min={0}
            max={500}
            value={threshold}
            onLive={(v) => { setSliding({ audioInputThreshold: v }) }}
            onCommit={(v) => { commit({ audioInputThreshold: v }) }}
          />
        </div>
        <p className="mt-1 text-xs text-gray-600">{t('audioInput.thresholdHint')}</p>
      </div>
    </div>
  )
}
