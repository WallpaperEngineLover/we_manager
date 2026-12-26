import { useQuery } from '@tanstack/react-query'
import { LED_EFFECT_KINDS, isAnimated } from '@shared/ledEffects'
import type { LedEffect, LedEffectStatus, LedSettings } from '@shared/types'
import { compactInputClass } from '../common/inputClass'
import { t } from '../../i18n'

function statusText({ state, devices }: LedEffectStatus, server: string): string | null {
  if (state === 'running') return t('settings.ledsLit', { count: devices })
  if (state === 'waiting') return t('settings.ledsWaiting')
  if (state === 'noServer') return t('settings.ledsNoServer', { server })
  return state === 'oldServer' ? t('settings.ledsOldServer') : null
}

export default function LedEffectSettings({ leds, onChange }: { leds: LedSettings; onChange: (effect: LedEffect) => void }) {
  const { effect, server } = leds
  const { data: status } = useQuery({
    queryKey: ['led-effect-status'],
    queryFn: () => window.electronAPI.config.getLedEffectStatus(),
    refetchInterval: 1500
  })
  const line = status && statusText(status, server)
  const change = (patch: Partial<LedEffect>) => { onChange({ ...effect, ...patch }) }
  const colors = [
    ...(effect.kind === 'cycle' || effect.kind === 'wave' ? [] : (['color'] as const)),
    ...(effect.kind === 'gradient' ? (['color2'] as const) : [])
  ]

  return (
    <div className="space-y-3">
      <label className="flex items-center gap-3 text-sm text-gray-300">
        {t('settings.ledsEffect')}
        <select value={effect.kind} onChange={(e) => { change({ kind: e.target.value as LedEffect['kind'] }) }} className={compactInputClass}>
          {LED_EFFECT_KINDS.map((kind) => <option key={kind} value={kind}>{t(`settings.ledsEffect.${kind}`)}</option>)}
        </select>
      </label>
      {colors.map((key) => (
        <label key={key} className="flex items-center gap-3 text-sm text-gray-300">
          {t(key === 'color' ? 'settings.ledsColor' : 'settings.ledsColor2')}
          <input
            type="color"
            value={effect[key]}
            onChange={(e) => { change({ [key]: e.target.value }) }}
            className="h-8 w-16 cursor-pointer rounded-lg bg-fg/5"
          />
        </label>
      ))}
      {isAnimated(effect) && (
        <label className="flex items-center gap-3 text-sm text-gray-300">
          {t('settings.ledsSpeed')}
          <input type="range" min={0} max={100} value={effect.speed} onChange={(e) => { change({ speed: Number(e.target.value) }) }} className="w-56" />
        </label>
      )}
      <p className="text-xs text-gray-600">{t('settings.ledsEffectHint')}</p>
      {line && <p className={`text-xs ${status.state === 'running' ? 'text-gray-400' : 'text-amber-400'}`}>{line}</p>}
    </div>
  )
}
