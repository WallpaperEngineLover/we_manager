import { useState } from 'react'
import { Music2 } from 'lucide-react'
import { useKeyedCommits } from '../../../hooks/useKeyedCommits'
import { useConfig } from '../../../hooks/queries'
import { useFileQuery } from '../../../hooks/useWallpaperStamp'
import { t } from '../../../i18n'
import { LiveBadge, SectionHeader } from './SidebarSection'
import type { SceneSectionProps } from './sidebarPersist'
import SliderRow from './SliderRow'

export default function AudioReactivitySection({ id, meta, localPath, stamp, lweInstalled, live, persist }: SceneSectionProps) {
  const [audioOpen, setAudioOpen] = useState(false)

  const { data: audioObjectProperties = [], isLoading: audioObjectsLoading } = useFileQuery('lwe-audio-objects', localPath, stamp, lweInstalled, (path) =>
    window.electronAPI.lwe.listAudioObjects(path)
  )
  // sensitivity is per object, which can drive several properties
  const audioObjects: { objectId: string; objectName: string; properties: string[] }[] = []
  for (const p of audioObjectProperties) {
    const existing = audioObjects.find((o) => o.objectId === p.objectId)
    if (existing) existing.properties.push(p.property)
    else audioObjects.push({ objectId: p.objectId, objectName: p.objectName, properties: [p.property] })
  }
  const defaultSensitivity = useConfig()?.defaultAudioSensitivity ?? 1
  const audioSensitivity = meta?.audioSensitivity ?? {}

  const audioCommits = useKeyedCommits<number>(id, audioSensitivity, (next) =>
    persist({ audioSensitivity: next })
  )

  if (!(localPath && lweInstalled && (audioObjectsLoading || audioObjects.length > 0))) return null

  return (
    <div className="border-t border-fg/5 pt-2">
      <SectionHeader
        icon={Music2}
        title={t('detail.audioReactivity')}
        busy={audioObjectsLoading}
        badge={live && <LiveBadge />}
        open={audioOpen}
        onToggle={() => { setAudioOpen((v) => !v) }}
      />
      {audioOpen && (
        <div className="mt-1.5 space-y-0.5">
          {audioObjects.map((obj) => (
            <SliderRow
              key={obj.objectId}
              label={obj.objectName}
              title={obj.properties.join(', ')}
              min={0}
              max={200}
              step={5}
              value={Math.round((audioCommits.values[obj.objectId] ?? defaultSensitivity) * 100)}
              text={(percent) => (percent === 0 ? t('detail.locked') : `${percent}%`)}
              onCommit={(percent) => { audioCommits.commit(obj.objectId, percent / 100) }}
            />
          ))}
        </div>
      )}
    </div>
  )
}
