import { Move } from 'lucide-react'
import { DEFAULT_ALIGNMENT, isDefaultAlignment } from '@shared/alignment'
import type { MessageKey } from '@shared/i18n'
import type { ClampMode, WallpaperAlignment } from '@shared/types'
import { t } from '../../../i18n'
import { useAdvancedVisible } from '../Advanced'
import RangeInput from '../RangeInput'
import SidebarSection, { LiveBadge } from './SidebarSection'
import type { SceneSectionProps } from './sidebarPersist'
import { useDraftCommit } from './useDraftCommit'

const ALIGNMENT_ROWS: { key: keyof WallpaperAlignment; label: MessageKey; max: number }[] = [
  { key: 'position', label: 'detail.alignmentPosition', max: 100 },
  { key: 'x', label: 'detail.alignmentX', max: 100 },
  { key: 'y', label: 'detail.alignmentY', max: 100 },
  { key: 'zoom', label: 'detail.alignmentZoom', max: 200 }
]

export default function AlignmentSection({ meta, localPath, lweInstalled, live, persist, preview }: SceneSectionProps) {
  const edit = useDraftCommit(meta?.alignment ?? DEFAULT_ALIGNMENT, (next) =>
    persist({ alignment: isDefaultAlignment(next) ? undefined : next })
  )
  const alignment = edit.value
  const showClamp = useAdvancedVisible(!!meta?.clampMode)

  const clampMode: ClampMode = meta?.clampMode ?? 'border'

  if (!(localPath && lweInstalled && meta?.type && meta.type !== 'application')) return null

  return (
    <SidebarSection
      icon={Move}
      title={t('detail.alignment')}
      hint={t('detail.alignmentHint')}
      busy={edit.committing}
      badge={live && <LiveBadge label={t('image.live')} />}
    >
      <div className="mt-1.5 space-y-1">
        {ALIGNMENT_ROWS.map(({ key, label, max }) => (
          <div key={key} className="flex items-center gap-1.5">
            <span className="w-16 shrink-0 text-[10px] normal-case text-gray-500">{t(label)}</span>
            <RangeInput
              min={0}
              max={max}
              step={1}
              value={alignment[key]}
              disabled={edit.committing}
              onLive={(v) => {
                const next = { ...alignment, [key]: v }
                edit.setDraft(next)
                preview({ alignment: next })
              }}
              onCommit={(v) => { void edit.commit({ ...alignment, [key]: v }) }}
            />
            <span className="w-8 shrink-0 text-right text-[10px] text-gray-400">{alignment[key]}</span>
          </div>
        ))}
        <div className="flex items-center justify-end gap-1.5">
          {showClamp && <span className="flex-1 text-[10px] normal-case text-gray-500" title={t('detail.clampHint')}>{t('detail.clamp')}</span>}
          {!isDefaultAlignment(alignment) && (
            <button
              type="button"
              className="text-[10px] text-gray-400 hover:text-gray-200"
              onClick={() => { void edit.commit(DEFAULT_ALIGNMENT) }}
            >
              {t('common.reset')}
            </button>
          )}
          {showClamp && (
            <select
              value={clampMode}
              onChange={(e) => { void persist({ clampMode: e.target.value === 'border' ? undefined : (e.target.value as ClampMode) }) }}
              className="rounded bg-fg/5 px-2 py-0.5 text-xs text-gray-200 outline-none focus:ring-1 focus:ring-accent-500"
            >
              <option value="border">{t('detail.clampBorder')}</option>
              <option value="clamp">{t('detail.clampEdge')}</option>
              <option value="repeat">{t('detail.clampRepeat')}</option>
            </select>
          )}
        </div>
      </div>
    </SidebarSection>
  )
}
