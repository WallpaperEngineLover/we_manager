import { useState } from 'react'
import { SlidersHorizontal, ToggleLeft, ToggleRight } from 'lucide-react'
import clsx from 'clsx'
import type { LweProperty } from '@shared/types'
import { useKeyedCommits } from '../../../hooks/useKeyedCommits'
import { useFileQuery } from '../../../hooks/useWallpaperStamp'
import { t } from '../../../i18n'
import { ShortcutRow } from '../ShortcutRow'
import { LiveBadge, SectionHeader } from './SidebarSection'
import { PropertyLayoutRow } from './PropertyLayoutRow'
import type { SceneSectionProps } from './sidebarPersist'
import SliderRow from './SliderRow'

const EDITABLE = new Set<LweProperty['type']>(['boolean', 'slider', 'combo', 'usershortcut'])

function PropertyRow({
  property,
  value,
  onCommit
}: {
  property: LweProperty
  value: string
  onCommit: (value: string) => void
}) {
  const label = property.text || property.name

  if (property.layout) {
    return <PropertyLayoutRow property={property} />
  }

  if (property.type === 'usershortcut') {
    return <ShortcutRow property={property} value={value} onCommit={onCommit} />
  }

  if (property.type === 'boolean') {
    const on = value === '1' || value === 'true'
    return (
      <button
        onClick={() => { onCommit(on ? '0' : '1') }}
        title={property.name}
        className={clsx(
          'flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-xs transition-colors hover:bg-fg/5',
          on ? 'text-gray-200' : 'text-gray-500'
        )}
      >
        {on ? (
          <ToggleRight size={14} className="shrink-0 text-accent-400" />
        ) : (
          <ToggleLeft size={14} className="shrink-0 text-gray-600" />
        )}
        <span className="flex-1 truncate">{label}</span>
      </button>
    )
  }

  if (property.type === 'slider') {
    return (
      <SliderRow
        label={label}
        title={property.name}
        min={property.min ?? 0}
        max={property.max ?? 100}
        step={property.step || 1}
        value={Number(value) || 0}
        text={String}
        onCommit={(v) => { onCommit(String(v)) }}
      />
    )
  }

  if (property.type === 'combo') {
    return (
      <label className="flex items-center gap-2 px-1.5 py-1 text-xs text-gray-300">
        <span className="flex-1 truncate" title={property.name}>
          {label}
        </span>
        <select
          value={value}
          onChange={(e) => { onCommit(e.target.value) }}
          className="rounded bg-fg/5 px-1.5 py-0.5 text-xs text-gray-300 outline-none focus:ring-1 focus:ring-accent-500"
        >
          {property.options?.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </label>
    )
  }

  return null
}

export default function PropertiesSection({ id, meta, localPath, stamp, lweInstalled, live, persist }: SceneSectionProps) {
  const [propertiesOpen, setPropertiesOpen] = useState(false)

  const { data: allProperties = [], isLoading: propertiesLoading } = useFileQuery('lwe-properties', localPath, stamp, lweInstalled, (path) =>
    window.electronAPI.lwe.listProperties(path)
  )
  const properties = allProperties.filter((p) => EDITABLE.has(p.type) || p.layout)
  const propertyOverrides = meta?.propertyOverrides ?? {}

  const propertyCommits = useKeyedCommits<string>(id, propertyOverrides, (next) =>
    persist({ propertyOverrides: next })
  )

  if (!(localPath && lweInstalled && (propertiesLoading || properties.length > 0))) return null

  return (
    <div className="border-t border-fg/5 pt-2">
      <SectionHeader
        icon={SlidersHorizontal}
        title={t('detail.properties')}
        busy={propertiesLoading}
        badge={live && <LiveBadge />}
        open={propertiesOpen}
        onToggle={() => { setPropertiesOpen((v) => !v) }}
      />
      {propertiesOpen && (
        <div className="mt-1.5 space-y-0.5">
          {properties.map((prop) => (
            <PropertyRow
              key={`${id}-${prop.name}`}
              property={prop}
              value={propertyCommits.values[prop.name] ?? prop.value}
              onCommit={(value) => { propertyCommits.commit(prop.name, value) }}
            />
          ))}
        </div>
      )}
    </div>
  )
}
