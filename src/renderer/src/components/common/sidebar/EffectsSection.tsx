import { useState } from 'react'
import { Sparkles } from 'lucide-react'
import { useFileQuery } from '../../../hooks/useWallpaperStamp'
import { t } from '../../../i18n'
import { SectionHeader } from './SidebarSection'
import { VisibilityRow, afterToggle, objectState } from './VisibilityRow'
import type { SceneSectionProps } from './sidebarPersist'
import { useDraftCommit } from './useDraftCommit'

export default function EffectsSection({ id, meta, localPath, stamp, lweInstalled, persist }: SceneSectionProps) {
  const [effectsOpen, setEffectsOpen] = useState(false)

  const { data: effects = [], isLoading: effectsLoading } = useFileQuery('lwe-effects', localPath, stamp, lweInstalled, (path) =>
    window.electronAPI.lwe.listEffects(path)
  )
  const edit = useDraftCommit(id, { disabledEffects: meta?.disabledEffects ?? [], enabledEffects: meta?.enabledEffects ?? [] }, persist)
  const { disabledEffects, enabledEffects } = edit.value

  function toggleEffect(effectId: string) {
    const { disabled, enabled } = afterToggle(disabledEffects, enabledEffects, effectId)
    edit.commit({ disabledEffects: disabled, enabledEffects: enabled })
  }

  if (!(localPath && lweInstalled && (effectsLoading || effects.length > 0))) return null

  return (
    <div className="border-t border-fg/5 pt-2">
      <SectionHeader
        icon={Sparkles}
        title={t('detail.effects')}
        busy={effectsLoading || edit.committing}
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
              visibleTitle={t('detail.effectVisible')}
              hiddenTitle={t('detail.effectDisabled')}
              onToggle={() => { toggleEffect(fx.id) }}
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
