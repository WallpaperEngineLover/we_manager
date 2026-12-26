import { Move } from 'lucide-react'
import { t } from '../../../i18n'
import RangeInput from '../RangeInput'
import SidebarSection, { LiveBadge } from './SidebarSection'
import type { SceneSectionProps } from './sidebarPersist'
import { useDraftCommit } from './useDraftCommit'

const OFFSET_ROWS = [
  { key: 'offsetX', label: 'detail.leftRight' },
  { key: 'offsetY', label: 'detail.upDown' }
] as const

export default function PositionSection({ meta, localPath, lweInstalled, live, persist, preview }: SceneSectionProps) {
  const edit = useDraftCommit({ offsetX: meta?.offsetX ?? 0, offsetY: meta?.offsetY ?? 0 }, persist)

  if (!(localPath && lweInstalled && meta?.type && meta.type !== 'application')) return null

  return (
    <SidebarSection
      icon={Move}
      title={t('detail.position')}
      busy={edit.committing}
      badge={live && <LiveBadge label={t('image.live')} />}
    >
      <div className="mt-1.5 space-y-1">
        {OFFSET_ROWS.map(({ key, label }) => (
          <div key={key} className="flex items-center gap-1.5">
            <span className="w-12 shrink-0 text-[10px] normal-case text-gray-500">{t(label)}</span>
            <RangeInput
              min={-100}
              max={100}
              step={1}
              value={Math.round(edit.value[key] * 100)}
              disabled={edit.committing}
              onLive={(v) => {
                const next = { ...edit.value, [key]: v / 100 }
                edit.setDraft(next)
                preview(next)
              }}
              onCommit={(v) => { void edit.commit({ ...edit.value, [key]: v / 100 }) }}
            />
            <span className="w-8 shrink-0 text-right text-[10px] text-gray-400">{Math.round(edit.value[key] * 100)}</span>
          </div>
        ))}
      </div>
    </SidebarSection>
  )
}
