import { useState } from 'react'
import { Volume2 } from 'lucide-react'
import { useKeyedCommits } from '../../../hooks/useKeyedCommits'
import { t } from '../../../i18n'
import { LiveBadge, SectionHeader } from './SidebarSection'
import { useSceneObjects } from './useSceneObjects'
import type { SceneSectionProps } from './sidebarPersist'
import SliderRow from './SliderRow'

function volumeText(volume: number, untouched: boolean): string {
  if (untouched) return t('detail.scalingDefault')
  return volume === 0 ? t('detail.muted') : `${Math.round(volume * 100)}%`
}

export default function SoundTracksSection({ id, meta, localPath, stamp, lweInstalled, live, persist }: SceneSectionProps) {
  const [soundTracksOpen, setSoundTracksOpen] = useState(false)
  const { data: objects = [], isLoading: objectsLoading } = useSceneObjects(localPath, stamp, lweInstalled)

  const soundObjects = objects.filter((o) => o.type === 'sound')
  const soundVolume = meta?.soundVolume ?? {}
  const soundCommits = useKeyedCommits<number>(id, soundVolume, (next) => persist({ soundVolume: next }))

  if (!(localPath && lweInstalled && (objectsLoading || soundObjects.length > 0))) return null

  return (
    <div className="border-t border-fg/5 pt-2">
      <SectionHeader
        icon={Volume2}
        title={t('detail.soundTracks')}
        busy={objectsLoading}
        badge={live && <LiveBadge label={t('image.live')} />}
        open={soundTracksOpen}
        onToggle={() => { setSoundTracksOpen((v) => !v) }}
      />
      {soundTracksOpen && (
        <div className="mt-1.5 space-y-0.5">
          {soundObjects.map((obj) => (
            <SliderRow
              key={obj.id}
              label={obj.name}
              title={obj.name}
              min={0}
              max={1}
              step={0.1}
              value={soundCommits.values[obj.id] ?? 1}
              text={(volume, dragging) => volumeText(volume, !dragging && soundCommits.values[obj.id] === undefined)}
              onCommit={(level) => { soundCommits.commit(obj.id, level) }}
            />
          ))}
        </div>
      )}
    </div>
  )
}
