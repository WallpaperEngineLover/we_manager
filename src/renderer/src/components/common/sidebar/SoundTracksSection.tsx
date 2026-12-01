import { useState } from 'react'
import { ChevronDown, ChevronRight, Loader2, Volume2 } from 'lucide-react'
import { useKeyedCommits } from '../../../hooks/useKeyedCommits'
import { t } from '../../../i18n'
import RangeInput from '../RangeInput'
import { LiveBadge } from './SidebarSection'
import { useSceneObjects } from './useSceneObjects'
import type { SceneSectionProps } from './sidebarPersist'

function SoundTrackRow({
  trackName,
  volume,
  onCommit
}: {
  trackName: string
  volume: number
  onCommit: (volume: number) => void
}) {
  const [draft, setDraft] = useState<number | null>(null)
  const value = draft ?? volume

  return (
    <div className="px-1.5 py-1">
      <div className="mb-0.5 flex items-center justify-between text-xs text-gray-400">
        <span className="truncate" title={trackName}>
          {trackName}
        </span>
        <span className="text-gray-500">{value === 0 ? 'muted' : `${Math.round(value * 100)}%`}</span>
      </div>
      <RangeInput
        min={0}
        max={1}
        step={0.1}
        value={value}
        onLive={setDraft}
        onCommit={(v) => { onCommit(v); setDraft(null) }}
      />
    </div>
  )
}

export default function SoundTracksSection({ id, meta, localPath, lweInstalled, live, persist }: SceneSectionProps) {
  const [soundTracksOpen, setSoundTracksOpen] = useState(false)
  const { data: objects = [], isLoading: objectsLoading } = useSceneObjects(localPath, meta?.updatedAt, lweInstalled)

  const soundObjects = objects.filter((o) => o.type === 'sound')
  const soundVolume = meta?.soundVolume ?? {}
  const soundCommits = useKeyedCommits<number>(id, soundVolume, (next) => persist({ soundVolume: next }))

  if (!(localPath && lweInstalled && (objectsLoading || soundObjects.length > 0))) return null

  return (
    <div className="border-t border-fg/5 pt-2">
      <button
        onClick={() => { setSoundTracksOpen((v) => !v) }}
        className="flex w-full items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 hover:text-gray-300"
      >
        {soundTracksOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        <Volume2 size={12} />
        <span className="flex-1 text-left">{t('detail.soundTracks')}</span>
        {live && <LiveBadge label={t('image.live')} />}
        {objectsLoading && <Loader2 size={11} className="animate-spin" />}
      </button>
      {soundTracksOpen && (
        <div className="mt-1.5 space-y-0.5">
          {soundObjects.map((obj) => (
            <SoundTrackRow
              key={obj.id}
              trackName={obj.name}
              volume={soundCommits.values[obj.id] ?? 0}
              onCommit={(level) => { soundCommits.commit(obj.id, level) }}
            />
          ))}
        </div>
      )}
    </div>
  )
}
