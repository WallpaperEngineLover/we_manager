import { useState } from 'react'
import { ChevronDown, ChevronRight, Loader2, Sparkles } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import type { LweSceneEffect } from '@shared/types'
import { t } from '../../../i18n'
import { VisibilityRow, objectState, type ObjectState } from './VisibilityRow'
import type { SceneSectionProps } from './sidebarPersist'

function EffectRow({
  effect,
  state,
  busy,
  onToggle
}: {
  effect: LweSceneEffect
  state: ObjectState
  busy: boolean
  onToggle: () => void
}) {
  return (
    <VisibilityRow
      name={effect.name}
      state={state}
      busy={busy}
      visibleTitle={t('detail.effectVisible')}
      hiddenTitle={t('detail.effectDisabled')}
      onToggle={onToggle}
    >
      <span className="shrink-0 truncate text-gray-600" title={effect.objectName}>
        {t('detail.onObject', { name: effect.objectName })}
      </span>
    </VisibilityRow>
  )
}

export default function EffectsSection({ meta, localPath, lweInstalled, persist }: SceneSectionProps) {
  const [effectsOpen, setEffectsOpen] = useState(false)
  const [togglingEffectId, setTogglingEffectId] = useState<string | null>(null)

  const { data: effects = [], isLoading: effectsLoading } = useQuery({
    queryKey: ['lwe-effects', localPath, meta?.updatedAt],
    queryFn: () => window.electronAPI.lwe.listEffects(localPath!),
    enabled: !!localPath && lweInstalled,
    staleTime: Infinity,
    retry: false
  })
  const disabledEffects = meta?.disabledEffects ?? []
  const enabledEffects = meta?.enabledEffects ?? []

  async function toggleEffect(effectId: string) {
    if (togglingEffectId) return
    const disabled = new Set(disabledEffects)
    const enabled = new Set(enabledEffects)
    if (disabled.has(effectId)) {
      disabled.delete(effectId)
      enabled.add(effectId)
    } else if (enabled.has(effectId)) {
      enabled.delete(effectId)
    } else {
      disabled.add(effectId)
    }
    setTogglingEffectId(effectId)
    try {
      await persist({ disabledEffects: [...disabled], enabledEffects: [...enabled] })
    } finally {
      setTogglingEffectId(null)
    }
  }

  if (!(localPath && lweInstalled && (effectsLoading || effects.length > 0))) return null

  return (
    <div className="border-t border-fg/5 pt-2">
      <button
        onClick={() => { setEffectsOpen((v) => !v) }}
        className="flex w-full items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 hover:text-gray-300"
      >
        {effectsOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        <Sparkles size={12} />
        <span className="flex-1 text-left">{t('detail.effects')}</span>
        {effectsLoading && <Loader2 size={11} className="animate-spin" />}
      </button>
      {effectsOpen && (
        <div className="mt-1.5 space-y-0.5">
          {effects.map((fx) => (
            <EffectRow
              key={fx.id}
              effect={fx}
              state={objectState(fx.id, disabledEffects, enabledEffects)}
              busy={togglingEffectId === fx.id}
              onToggle={() => void toggleEffect(fx.id)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
