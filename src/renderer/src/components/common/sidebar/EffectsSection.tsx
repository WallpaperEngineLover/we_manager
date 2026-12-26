import { useState } from 'react'
import { Sparkles } from 'lucide-react'
import { useFileQuery } from '../../../hooks/useWallpaperStamp'
import { t } from '../../../i18n'
import { SectionHeader } from './SidebarSection'
import { VisibilityRow, afterToggle, objectState } from './VisibilityRow'
import type { SceneSectionProps } from './sidebarPersist'

export default function EffectsSection({ meta, localPath, stamp, lweInstalled, persist }: SceneSectionProps) {
  const [effectsOpen, setEffectsOpen] = useState(false)
  const [togglingEffectId, setTogglingEffectId] = useState<string | null>(null)

  const { data: effects = [], isLoading: effectsLoading } = useFileQuery('lwe-effects', localPath, stamp, lweInstalled, (path) =>
    window.electronAPI.lwe.listEffects(path)
  )
  const disabledEffects = meta?.disabledEffects ?? []
  const enabledEffects = meta?.enabledEffects ?? []

  async function toggleEffect(effectId: string) {
    if (togglingEffectId) return
    const { disabled, enabled } = afterToggle(disabledEffects, enabledEffects, effectId)
    setTogglingEffectId(effectId)
    try {
      await persist({ disabledEffects: disabled, enabledEffects: enabled })
    } finally {
      setTogglingEffectId(null)
    }
  }

  if (!(localPath && lweInstalled && (effectsLoading || effects.length > 0))) return null

  return (
    <div className="border-t border-fg/5 pt-2">
      <SectionHeader
        icon={Sparkles}
        title={t('detail.effects')}
        busy={effectsLoading}
        open={effectsOpen}
        onToggle={() => { setEffectsOpen((v) => !v) }}
      />
      {effectsOpen && (
        <div className="mt-1.5 space-y-0.5">
          {effects.map((fx) => (
            <VisibilityRow
              key={fx.id}
              name={fx.name}
              state={objectState(fx.id, disabledEffects, enabledEffects)}
              busy={togglingEffectId === fx.id}
              visibleTitle={t('detail.effectVisible')}
              hiddenTitle={t('detail.effectDisabled')}
              onToggle={() => void toggleEffect(fx.id)}
            >
              <span className="shrink-0 truncate text-gray-600" title={fx.objectName}>
                {t('detail.onObject', { name: fx.objectName })}
              </span>
            </VisibilityRow>
          ))}
        </div>
      )}
    </div>
  )
}
