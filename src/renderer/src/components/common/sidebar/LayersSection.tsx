import { useState } from 'react'
import { ChevronDown, ChevronRight, CloudFog, Layers, Loader2 } from 'lucide-react'
import clsx from 'clsx'
import type { LweSceneObject } from '@shared/types'
import { t } from '../../../i18n'
import { LiveBadge } from './SidebarSection'
import { VisibilityRow, objectState, type ObjectState } from './VisibilityRow'
import { useBusy } from '../../../hooks/useBusy'
import { useSceneObjects } from './useSceneObjects'
import type { SceneSectionProps } from './sidebarPersist'

function LayerRow({
  object,
  state,
  busy,
  onToggle
}: {
  object: LweSceneObject
  state: ObjectState
  busy: boolean
  onToggle: () => void
}) {
  return (
    <VisibilityRow
      name={object.name}
      state={state}
      busy={busy}
      visibleTitle={t('detail.layerVisible')}
      hiddenTitle={t('detail.layerHidden')}
      onToggle={onToggle}
    >
      <span className="shrink-0 text-gray-600">{object.type}</span>
    </VisibilityRow>
  )
}

interface ObjectLists {
  disabledObjects: string[]
  enabledObjects: string[]
}

function afterObjectToggle({ disabledObjects, enabledObjects }: ObjectLists, id: string): ObjectLists {
  const disabled = new Set(disabledObjects)
  const enabled = new Set(enabledObjects)
  if (disabled.has(id)) {
    disabled.delete(id)
    enabled.add(id)
  } else if (enabled.has(id)) {
    enabled.delete(id)
  } else {
    disabled.add(id)
  }
  return { disabledObjects: [...disabled], enabledObjects: [...enabled] }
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

function FogButton({ fogDisabled, busy, onToggle }: { fogDisabled: boolean; busy: boolean; onToggle: () => void }) {
  return (
    <button
      onClick={onToggle}
      disabled={busy}
      title={fogDisabled ? t('detail.fogDisabled') : t('detail.fogEnabled')}
      className={clsx(
        'flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium normal-case transition-colors disabled:opacity-40',
        fogDisabled ? 'bg-fg/5 text-gray-500' : 'bg-fg/10 text-gray-300 hover:bg-fg/15'
      )}
    >
      {busy ? <Loader2 size={10} className="animate-spin" /> : <CloudFog size={10} />}
      {t('detail.fog')}
    </button>
  )
}

function LayersHeader({ open, live, loading, onToggle }: { open: boolean; live: boolean; loading: boolean; onToggle: () => void }) {
  return (
    <button
      onClick={onToggle}
      className="flex flex-1 items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 hover:text-gray-300"
    >
      {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
      <Layers size={12} />
      <span className="flex-1 text-left">{t('detail.layers')}</span>
      {live && <LiveBadge label={t('image.live')} />}
      {loading && <Loader2 size={11} className="animate-spin" />}
    </button>
  )
}

export default function LayersSection({ meta, localPath, lweInstalled, live, persist }: SceneSectionProps) {
  const [layersOpen, setLayersOpen] = useState(false)
  const [togglingObjectId, setTogglingObjectId] = useState<string | null>(null)
  const [togglingFog, runFogToggle] = useBusy()
  const { data: objects = [], isLoading: objectsLoading } = useSceneObjects(localPath, meta?.updatedAt, lweInstalled)
  const lists: ObjectLists = { disabledObjects: meta?.disabledObjects ?? [], enabledObjects: meta?.enabledObjects ?? [] }
  const fogIds = objects.filter((o) => /fog/i.test(o.name)).map((o) => o.id)
  const fogDisabled = fogIds.length > 0 && fogIds.every((id) => lists.disabledObjects.includes(id))

  async function toggleObject(objId: string) {
    if (togglingObjectId) return
    setTogglingObjectId(objId)
    try {
      await persist(afterObjectToggle(lists, objId))
    } finally {
      setTogglingObjectId(null)
    }
  }

  async function toggleFog() {
    if (togglingFog || fogIds.length === 0) return
    await runFogToggle(() => persist(afterFogToggle(lists, fogIds, fogDisabled)))
  }

  if (!(localPath && lweInstalled && (objectsLoading || objects.length > 0))) return null

  return (
    <div className="border-t border-fg/5 pt-2">
      <div className="flex items-center gap-1.5">
        <LayersHeader open={layersOpen} live={!!live} loading={objectsLoading} onToggle={() => { setLayersOpen((v) => !v) }} />
        {fogIds.length > 0 && <FogButton fogDisabled={fogDisabled} busy={togglingFog} onToggle={() => void toggleFog()} />}
      </div>
      {layersOpen && (
        <div className="mt-1.5 space-y-0.5">
          {objects.map((obj) => (
            <LayerRow
              key={obj.id}
              object={obj}
              state={objectState(obj.id, lists.disabledObjects, lists.enabledObjects)}
              busy={togglingObjectId === obj.id}
              onToggle={() => void toggleObject(obj.id)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
