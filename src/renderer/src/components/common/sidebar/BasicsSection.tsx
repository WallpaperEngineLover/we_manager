import { SlidersVertical } from 'lucide-react'
import { DEFAULT_ENGINE_VOLUME } from '@shared/constants'
import { normalizeWallpaperFlags } from '@shared/engineFlags'
import type { ScalingMode } from '@shared/types'
import { useConfig } from '../../../hooks/queries'
import { t } from '../../../i18n'
import { CornerColorRow, FpsRow, ScalingRow, SpeedRow, VolumeRow, ZoomRow } from './BasicsRows'
import SidebarSection, { LiveBadge } from './SidebarSection'
import type { SceneSectionProps } from './sidebarPersist'
import { useBusy } from '../../../hooks/useBusy'
import { useDraftCommit } from './useDraftCommit'

export default function BasicsSection({ meta, localPath, lweInstalled, live, persist, preview }: SceneSectionProps) {
  const config = useConfig()
  const globalAutomute = !!config?.engineFlags?.automute
  const automuteIgnored = meta?.engineFlags?.automute === false
  const [togglingAutomute, runAutomute] = useBusy()

  function toggleAutomuteIgnore() {
    if (togglingAutomute || !meta) return
    const next = { ...meta.engineFlags }
    if (automuteIgnored) delete next.automute
    else next.automute = false
    void runAutomute(() => persist({ engineFlags: normalizeWallpaperFlags(next) }))
  }

  const volumeEdit = useDraftCommit(meta?.volumeOverride ?? config?.defaultWallpaperVolume ?? DEFAULT_ENGINE_VOLUME, (v) => persist({ volumeOverride: v }))

  const [isCommittingScaling, runScaling] = useBusy()
  const scalingMode = meta?.scalingMode ?? 'default'

  function commitScaling(mode: ScalingMode) {
    if (isCommittingScaling || mode === scalingMode) return
    void runScaling(() => persist({ scalingMode: mode }))
  }

  const zoomEdit = useDraftCommit(Math.round((meta?.zoom ?? 1) * 100), (percent) => persist({ zoom: percent / 100 }))

  // fps can't be hotswapped, so this always relaunches
  const fpsEdit = useDraftCommit<number | null>(meta?.fpsOverride ?? null, (value) => persist({ fpsOverride: value ?? undefined }))

  const speedEdit = useDraftCommit(Math.round((meta?.playbackSpeed ?? 1) * 100), (percent) => persist({ playbackSpeed: percent / 100 }))

  const [isCommittingCornerColor, runCornerColor] = useBusy()
  const cornerColor = meta?.cornerColor ?? '#000000'

  if (!(localPath && lweInstalled && meta?.type && meta.type !== 'application')) return null

  return (
    <>
      <SidebarSection
        icon={SlidersVertical}
        title={t('detail.basics')}
        busy={isCommittingScaling || zoomEdit.committing || speedEdit.committing || volumeEdit.committing}
        badge={live && <LiveBadge label={t('image.live')} />}
      >
        <div className="mt-2 space-y-2">
          <ScalingRow mode={scalingMode} busy={isCommittingScaling} onChange={commitScaling} />
          <ZoomRow edit={zoomEdit} onPreview={(percent) => { preview({ zoom: percent / 100 }) }} />
          <SpeedRow edit={speedEdit} onPreview={(percent) => { preview({ speed: percent / 100 }) }} />
          {(meta.type === 'video' || meta.type === 'scene') && (
            <VolumeRow
              edit={volumeEdit}
              hint={meta.type === 'scene' ? t('detail.volumeHint') : undefined}
              automute={{ show: globalAutomute || automuteIgnored, ignored: automuteIgnored, busy: togglingAutomute, onToggle: toggleAutomuteIgnore }}
              onPreview={(volume) => { preview({ volume }) }}
            />
          )}
        </div>
      </SidebarSection>

      <div className="space-y-2 border-t border-fg/5 pt-2">
        <FpsRow edit={fpsEdit} />
        <CornerColorRow
          color={cornerColor}
          busy={isCommittingCornerColor}
          onChange={(color) => { void runCornerColor(() => persist({ cornerColor: color })) }}
        />
      </div>
    </>
  )
}
