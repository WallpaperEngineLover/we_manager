import { useState } from 'react'
import { ChevronDown, ChevronRight, Loader2, SlidersHorizontal, ToggleLeft, ToggleRight } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import type { LweProperty } from '@shared/types'
import { useKeyedCommits } from '../../../hooks/useKeyedCommits'
import { t } from '../../../i18n'
import RangeInput from '../RangeInput'
import { ShortcutRow } from '../ShortcutRow'
import { LiveBadge } from './SidebarSection'
import type { SceneSectionProps } from './sidebarPersist'

// the only property types WE's customize UI shows
function PropertyRow({
  property,
  value,
  onCommit
}: {
  property: LweProperty
  value: string
  onCommit: (value: string) => void
}) {
  const [draft, setDraft] = useState<number | null>(null)
  const label = property.text || property.name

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
    const num = draft ?? (Number(value) || 0)
    return (
      <div className="px-1.5 py-1">
        <div className="mb-0.5 flex items-center justify-between text-xs text-gray-400">
          <span className="truncate" title={property.name}>
            {label}
          </span>
          <span className="text-gray-500">{num}</span>
        </div>
        <RangeInput
          min={property.min ?? 0}
          max={property.max ?? 100}
          step={property.step || 1}
          value={num}
          onLive={setDraft}
          onCommit={(v) => { onCommit(String(v)); setDraft(null) }}
        />
      </div>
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
          className="rounded bg-fg/5 px-1.5 py-0.5 text-xs text-gray-300 outline-none"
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

export default function PropertiesSection({ id, meta, localPath, lweInstalled, live, persist }: SceneSectionProps) {
  const [propertiesOpen, setPropertiesOpen] = useState(false)

  const { data: allProperties = [], isLoading: propertiesLoading } = useQuery({
    queryKey: ['lwe-properties', localPath, meta?.updatedAt],
    queryFn: () => window.electronAPI.lwe.listProperties(localPath!),
    enabled: !!localPath && lweInstalled,
    staleTime: Infinity,
    retry: false
  })
  const properties = allProperties.filter(
    (p) => p.type === 'boolean' || p.type === 'slider' || p.type === 'combo' || p.type === 'usershortcut'
  )
  const propertyOverrides = meta?.propertyOverrides ?? {}

  const propertyCommits = useKeyedCommits<string>(id, propertyOverrides, (next) =>
    persist({ propertyOverrides: next })
  )

  if (!(localPath && lweInstalled && (propertiesLoading || properties.length > 0))) return null

  return (
    <div className="border-t border-fg/5 pt-2">
      <button
        onClick={() => { setPropertiesOpen((v) => !v) }}
        className="flex w-full items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 hover:text-gray-300"
      >
        {propertiesOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        <SlidersHorizontal size={12} />
        <span className="flex-1 text-left">{t('detail.properties')}</span>
        {live && <LiveBadge label={t('image.live')} />}
        {propertiesLoading && <Loader2 size={11} className="animate-spin" />}
      </button>
      {propertiesOpen && (
        <div className="mt-1.5 space-y-0.5">
          {properties.map((prop) => (
            <PropertyRow
              key={prop.name}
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
