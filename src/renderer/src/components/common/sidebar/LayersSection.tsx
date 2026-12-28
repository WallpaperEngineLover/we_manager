import { useState } from 'react'
import { CloudFog, Layers } from 'lucide-react'
import clsx from 'clsx'
import { t } from '../../../i18n'
import { LiveBadge, SectionHeader } from './SidebarSection'
import { VisibilityRow, afterToggle, objectState } from './VisibilityRow'
import { useSceneObjects } from './useSceneObjects'
import type { SceneSectionProps } from './sidebarPersist'
import { useDraftCommit } from './useDraftCommit'

interface ObjectLists {
  disabledObjects: string[]
  enabledObjects: string[]
}

function afterFogToggle({ disabledObjects, enabledObjects }: ObjectLists, fogIds: string[], fogDisabled: boolean): ObjectLists {
  const disabled = new Set(disabledObjects)
  const enabled = new Set(enabledObjects)
  for (const id of fogIds) {
    if (fogDisabled) {
      disabled.delete(id)
    } else {
      disabled.add(id)
      enabled.delete(id)
    }
  }
  return { disabledObjects: [...disabled], enabledObjects: [...enabled] }
}

function FogButton({ fogDisabled, onToggle }: { fogDisabled: boolean; onToggle: () => void }) {
  return (
    <button
      onClick={onToggle}
      title={fogDisabled ? t('detail.fogDisabled') : t('detail.fogEnabled')}
      className={clsx(
        'flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium normal-case transition-colors',
        fogDisabled ? 'bg-fg/5 text-gray-500' : 'bg-fg/10 text-gray-300 hover:bg-fg/15'
      )}
    >
      <CloudFog size={10} />
      {t('detail.fog')}
    </button>
  )
}

export default function LayersSection({ id, meta, localPath, stamp, lweInstalled, live, persist }: SceneSectionProps) {
  const [layersOpen, setLayersOpen] = useState(false)
  const { data: objects = [], isLoading: objectsLoading } = useSceneObjects(localPath, stamp, lweInstalled)
  const edit = useDraftCommit<ObjectLists>(id, { disabledObjects: meta?.disabledObjects ?? [], enabledObjects: meta?.enabledObjects ?? [] }, persist)
  const lists = edit.value
  const fogIds = objects.filter((o) => /fog/i.test(o.name)).map((o) => o.id)
  const fogDisabled = fogIds.length > 0 && fogIds.every((fogId) => lists.disabledObjects.includes(fogId))

  function toggleObject(objId: string) {
    const { disabled, enabled } = afterToggle(lists.disabledObjects, lists.enabledObjects, objId)
    edit.commit({ disabledObjects: disabled, enabledObjects: enabled })
  }

  if (!(localPath && lweInstalled && (objectsLoading || objects.length > 0))) return null

  return (
    <div className="border-t border-fg/5 pt-2">
      <div className="flex items-center gap-1.5">
        <SectionHeader
          icon={Layers}
          title={t('detail.layers')}
          busy={objectsLoading || edit.committing}
          badge={live && <LiveBadge />}
          open={layersOpen}
          onToggle={() => { setLayersOpen((v) => !v) }}
        />
        {fogIds.length > 0 && <FogButton fogDisabled={fogDisabled} onToggle={() => { edit.commit(afterFogToggle(lists, fogIds, fogDisabled)) }} />}
      </div>
      {layersOpen && (
        <div className="mt-1.5 space-y-0.5">
          {objects.map((obj) => (
            <VisibilityRow
              key={obj.id}
              name={obj.name}
              state={objectState(obj.id, lists.disabledObjects, lists.enabledObjects)}
              visibleTitle={t('detail.layerVisible')}
              hiddenTitle={t('detail.layerHidden')}
              onToggle={() => { toggleObject(obj.id) }}
            >
              <span className="shrink-0 text-gray-600">{obj.type}</span>
            </VisibilityRow>
          ))}
        </div>
      )}
    </div>
  )
}
