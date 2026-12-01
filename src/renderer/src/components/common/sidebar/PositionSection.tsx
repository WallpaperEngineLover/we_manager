import { useState } from 'react'
import { Move } from 'lucide-react'
import { t } from '../../../i18n'
import RangeInput from '../RangeInput'
import SidebarSection, { LiveBadge } from './SidebarSection'
import type { SceneSectionProps } from './sidebarPersist'

export default function PositionSection({ meta, localPath, lweInstalled, live, persist, preview }: SceneSectionProps) {
  const [offsetXDraft, setOffsetXDraft] = useState<number | null>(null)
  const [offsetYDraft, setOffsetYDraft] = useState<number | null>(null)
  const [isCommittingOffset, setIsCommittingOffset] = useState(false)
  const offsetX = offsetXDraft ?? meta?.offsetX ?? 0
  const offsetY = offsetYDraft ?? meta?.offsetY ?? 0

  async function commitOffset(x: number, y: number) {
    setIsCommittingOffset(true)
    try {
      await persist({ offsetX: x, offsetY: y })
    } finally {
      setOffsetXDraft(null)
      setOffsetYDraft(null)
      setIsCommittingOffset(false)
    }
  }

  if (!(localPath && lweInstalled && meta?.type && meta.type !== 'application')) return null

  return (
    <SidebarSection
      icon={Move}
      title={t('detail.position')}
      busy={isCommittingOffset}
      badge={live && <LiveBadge label={t('image.live')} />}
    >
      <div className="mt-1.5 space-y-1">
        <div className="flex items-center gap-1.5">
          <span className="w-12 shrink-0 text-[10px] normal-case text-gray-500">{t('detail.leftRight')}</span>
          <RangeInput
            min={-100}
            max={100}
            step={1}
            value={Math.round(offsetX * 100)}
            disabled={isCommittingOffset}
            onLive={(v) => { const next = v / 100; setOffsetXDraft(next); preview({ offsetX: next, offsetY }) }}
            onCommit={(v) => { void commitOffset(v / 100, offsetY) }}
          />
          <span className="w-8 shrink-0 text-right text-[10px] text-gray-400">{Math.round(offsetX * 100)}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-12 shrink-0 text-[10px] normal-case text-gray-500">{t('detail.upDown')}</span>
          <RangeInput
            min={-100}
            max={100}
            step={1}
            value={Math.round(offsetY * 100)}
            disabled={isCommittingOffset}
            onLive={(v) => { const next = v / 100; setOffsetYDraft(next); preview({ offsetX, offsetY: next }) }}
            onCommit={(v) => { void commitOffset(offsetX, v / 100) }}
          />
          <span className="w-8 shrink-0 text-right text-[10px] text-gray-400">{Math.round(offsetY * 100)}</span>
        </div>
      </div>
    </SidebarSection>
  )
}
