import { useState } from 'react'
import { ChevronDown, ChevronRight, Loader2, Music2 } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { useKeyedCommits } from '../../../hooks/useKeyedCommits'
import { t } from '../../../i18n'
import RangeInput from '../RangeInput'
import { LiveBadge } from './SidebarSection'
import type { SceneSectionProps } from './sidebarPersist'

// one row per object, 0% = no pulse, 100% = as authored
function AudioObjectRow({
  objectName,
  properties,
  multiplier,
  onCommit
}: {
  objectName: string
  properties: string[]
  multiplier: number
  onCommit: (multiplier: number) => void
}) {
  const [draft, setDraft] = useState<number | null>(null)
  const percent = draft ?? Math.round(multiplier * 100)

  return (
    <div className="px-1.5 py-1">
      <div className="mb-0.5 flex items-center justify-between text-xs text-gray-400">
        <span className="truncate" title={properties.join(', ')}>
          {objectName}
        </span>
        <span className="text-gray-500">{percent === 0 ? 'locked' : `${percent}%`}</span>
      </div>
      <RangeInput
        min={0}
        max={200}
        step={5}
        value={percent}
        onLive={setDraft}
        onCommit={(v) => { onCommit(v / 100); setDraft(null) }}
      />
    </div>
  )
}

export default function AudioReactivitySection({ id, meta, localPath, lweInstalled, live, persist }: SceneSectionProps) {
  const [audioOpen, setAudioOpen] = useState(false)

  const { data: audioObjectProperties = [], isLoading: audioObjectsLoading } = useQuery({
    queryKey: ['lwe-audio-objects', localPath, meta?.updatedAt],
    queryFn: () => window.electronAPI.lwe.listAudioObjects(localPath!),
    enabled: !!localPath && lweInstalled,
    staleTime: Infinity,
    retry: false
  })
  // sensitivity is per object, which can drive several properties
  const audioObjects: { objectId: string; objectName: string; properties: string[] }[] = []
  for (const p of audioObjectProperties) {
    const existing = audioObjects.find((o) => o.objectId === p.objectId)
    if (existing) existing.properties.push(p.property)
    else audioObjects.push({ objectId: p.objectId, objectName: p.objectName, properties: [p.property] })
  }
  const audioSensitivity = meta?.audioSensitivity ?? {}

  const audioCommits = useKeyedCommits<number>(id, audioSensitivity, (next) =>
    persist({ audioSensitivity: next })
  )

  if (!(localPath && lweInstalled && (audioObjectsLoading || audioObjects.length > 0))) return null

  return (
    <div className="border-t border-fg/5 pt-2">
      <button
        onClick={() => { setAudioOpen((v) => !v) }}
        className="flex w-full items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 hover:text-gray-300"
      >
        {audioOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        <Music2 size={12} />
        <span className="flex-1 text-left">{t('detail.audioReactivity')}</span>
        {live && <LiveBadge label={t('image.live')} />}
        {audioObjectsLoading && <Loader2 size={11} className="animate-spin" />}
      </button>
      {audioOpen && (
        <div className="mt-1.5 space-y-0.5">
          {audioObjects.map((obj) => (
            <AudioObjectRow
              key={obj.objectId}
              objectName={obj.objectName}
              properties={obj.properties}
              multiplier={audioCommits.values[obj.objectId] ?? 1}
              onCommit={(multiplier) => { audioCommits.commit(obj.objectId, multiplier) }}
            />
          ))}
        </div>
      )}
    </div>
  )
}
