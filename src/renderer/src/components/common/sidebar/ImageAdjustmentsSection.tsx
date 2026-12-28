import { RotateCcw, SlidersHorizontal } from 'lucide-react'
import type { ImageAdjustments } from '@shared/types'
import { IMAGE_FILTERS, NEUTRAL_COLOR_VALUE, hasImageAdjustments } from '@shared/imageAdjustments'
import { t, translatedOr } from '../../../i18n'
import SidebarSection, { LiveBadge } from './SidebarSection'
import RangeInput from '../RangeInput'
import { useDraftCommit } from './useDraftCommit'
import type { MessageKey } from '@shared/i18n'

interface Props {
  id: string
  adjustments?: ImageAdjustments
  live: boolean
  onCommit: (adjustments: ImageAdjustments | undefined) => Promise<void>
  onPreview: (adjustments: ImageAdjustments) => void
}

type SliderKey = 'filterStrength' | 'brightness' | 'contrast' | 'saturation' | 'hue'

const COLOR_SLIDERS: { key: SliderKey; label: MessageKey }[] = [
  { key: 'brightness', label: 'image.brightness' },
  { key: 'contrast', label: 'image.contrast' },
  { key: 'saturation', label: 'image.saturation' },
  { key: 'hue', label: 'image.hue' }
]

const selectClass = 'w-full rounded bg-fg/5 px-1.5 py-1 text-xs text-gray-200 outline-none focus:ring-1 focus:ring-accent-500'

export default function ImageAdjustmentsSection({ id, adjustments = {}, live, onCommit, onPreview }: Props) {
  const { value: current, setDraft, committing: busy, commit } = useDraftCommit(id, adjustments, (next) =>
    onCommit(hasImageAdjustments(next) ? next : undefined)
  )

  function slide(key: SliderKey, value: number) {
    const next = { ...current, [key]: value }
    setDraft(next)
    onPreview(next)
  }

  function slider(key: SliderKey, label: string, fallback: number) {
    const value = current[key] ?? fallback
    return (
      <div key={key}>
        <div className="flex items-center text-[11px] text-gray-400">
          <span className="flex-1">{label}</span>
          <span>{value}</span>
        </div>
        <RangeInput
          min={0}
          max={100}
          value={value}
          onLive={(next) => { slide(key, next) }}
          onCommit={(next) => { commit({ ...current, [key]: next }) }}
        />
      </div>
    )
  }

  const colorsChanged = COLOR_SLIDERS.some(({ key }) => (current[key] ?? NEUTRAL_COLOR_VALUE) !== NEUTRAL_COLOR_VALUE)

  return (
    <SidebarSection
      icon={SlidersHorizontal}
      title={t('image.title')}
      busy={busy}
      defaultOpen={hasImageAdjustments(current)}
      badge={live && <LiveBadge />}
    >
      <div className="mt-1.5 space-y-2">
        <label className="block text-[11px] text-gray-400">
          {t('image.filter')}
          <select
            value={current.filter ?? ''}
            onChange={(e) => { commit({ ...current, filter: e.target.value }) }}
            className={selectClass}
          >
            <option value="">{t('image.noFilter')}</option>
            {IMAGE_FILTERS.map((f, i) => (
              <option key={f.value} value={f.value}>
                {i + 1} {translatedOr(`imageFilter.${f.value}`, f.label)}
              </option>
            ))}
          </select>
        </label>

        {current.filter && slider('filterStrength', t('image.filterStrength'), 100)}

        <label className="flex items-center gap-2 text-[11px] text-gray-400">
          <input
            type="checkbox"
            checked={current.colorEnabled ?? false}
            onChange={(e) => { commit({ ...current, colorEnabled: e.target.checked }) }}
            className="accent-accent-500"
          />
          <span className="flex-1">{t('image.colorOptions')}</span>
          {current.colorEnabled && colorsChanged && (
            <button
              onClick={(e) => {
                e.preventDefault()
                // explicit values, a running engine keeps whatever a request leaves out
                commit({
                  ...current,
                  brightness: NEUTRAL_COLOR_VALUE,
                  contrast: NEUTRAL_COLOR_VALUE,
                  saturation: NEUTRAL_COLOR_VALUE,
                  hue: NEUTRAL_COLOR_VALUE
                })
              }}
              title={t('image.resetColors')}
              className="text-gray-500 hover:text-gray-300"
            >
              <RotateCcw size={11} />
            </button>
          )}
        </label>

        {current.colorEnabled && COLOR_SLIDERS.map(({ key, label }) => slider(key, t(label), NEUTRAL_COLOR_VALUE))}

        <label className="flex items-center gap-2 text-[11px] text-gray-400">
          <input
            type="checkbox"
            checked={current.flip ?? false}
            onChange={(e) => { commit({ ...current, flip: e.target.checked }) }}
            className="accent-accent-500"
          />
          {t('image.flip')}
        </label>
      </div>
    </SidebarSection>
  )
}
