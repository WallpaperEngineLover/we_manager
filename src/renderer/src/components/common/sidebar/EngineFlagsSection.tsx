import { Gauge, TriangleAlert } from 'lucide-react'
import type { EngineFlags, FullscreenPauseMode, WallpaperEngineFlags, WallpaperMeta } from '@shared/types'
import { hasEngineFlags, normalizeWallpaperFlags } from '@shared/engineFlags'
import { BOOLEAN_FLAGS, CHOICE_FLAGS, FULLSCREEN_PAUSE_OPTIONS, isChanged, optionLabel, presetName } from '../../../constants/engineFlags'
import { useConfig } from '../../../hooks/queries'
import { setShowAdvanced, useShowAdvanced } from '../../../hooks/useAdvancedSettings'
import { useBusy } from '../../../hooks/useBusy'
import { t } from '../../../i18n'
import Advanced from '../Advanced'
import SidebarSection, { CustomBadge } from './SidebarSection'

interface Props {
  flags?: WallpaperEngineFlags
  onChange: (patch: Pick<WallpaperMeta, 'engineFlags' | 'fpsOverride'>) => Promise<void>
}

const selectClass = 'rounded bg-fg/5 px-1.5 py-1 text-xs text-gray-200 outline-none disabled:opacity-50'

const onOff = (value: boolean | undefined) => (value ? 'on' : 'off')
const onOffLabel = (value: boolean | undefined) => (value ? t('common.on') : t('common.off'))

export default function EngineFlagsSection({ flags = {}, onChange }: Props) {
  const [busy, runBusy] = useBusy()
  const showAdvanced = useShowAdvanced()

  const config = useConfig()
  const global = config?.engineFlags ?? {}
  const presets = config?.engineFlagPresets ?? []

  function commit(patch: Pick<WallpaperMeta, 'engineFlags' | 'fpsOverride'>) {
    return runBusy(() => onChange(patch))
  }

  function setFlag<K extends keyof WallpaperEngineFlags>(key: K, value: WallpaperEngineFlags[K] | undefined) {
    const next = { ...flags, [key]: value }
    if (value === undefined) delete next[key]
    void commit({ engineFlags: normalizeWallpaperFlags(next) })
  }

  function applyPreset(id: string) {
    const preset = presets.find((p) => p.id === id)
    if (!preset) return
    const presetFlags = normalizeWallpaperFlags(preset.flags)
    // engine flags in a patch apply a playing wallpaper again, so they only go in when the preset has some for a wallpaper
    const patch: Pick<WallpaperMeta, 'engineFlags' | 'fpsOverride'> = {}
    if (presetFlags) patch.engineFlags = { ...flags, ...presetFlags }
    if (preset.fps !== undefined) patch.fpsOverride = preset.fps ?? undefined
    if (Object.keys(patch).length > 0) void commit(patch)
  }

  return (
    <SidebarSection icon={Gauge} title={t('perf.title')} busy={busy} badge={hasEngineFlags(flags) && <CustomBadge label={t('thumb.customBadge')} />}>
      <div className="mt-2 flex flex-col gap-2">
        <p className="text-[11px] text-gray-600">{t('perf.overrideHint')}</p>

        <div className="flex items-center gap-2">
          <select
            value=""
            disabled={busy}
            onChange={(e) => { applyPreset(e.target.value) }}
            className={`${selectClass} flex-1`}
          >
            <option value="" disabled>
              {t('perf.applyPreset')}
            </option>
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {presetName(p)}
              </option>
            ))}
          </select>
          {hasEngineFlags(flags) && (
            <button
              onClick={() => void commit({ engineFlags: undefined })}
              disabled={busy}
              className="rounded bg-fg/5 px-2 py-1 text-xs text-gray-400 hover:bg-fg/10 disabled:opacity-50"
            >
              {t('common.reset')}
            </button>
          )}
        </div>

        {BOOLEAN_FLAGS.map(({ key, label, hint, recommended, advanced }) => (
          <Advanced key={key} inUse={!advanced || flags[key] !== undefined}>
            <label className="flex items-center justify-between gap-2 text-xs text-gray-300" title={hint && t(hint)}>
              <span className="flex items-center gap-2">
                {t(label)}
                {recommended && <span className="rounded bg-green-500/15 px-1.5 py-0.5 text-[10px] font-medium text-green-400">{t('flags.recommended')}</span>}
              </span>
              <select
                value={flags[key] === undefined ? 'inherit' : onOff(flags[key])}
                disabled={busy}
                onChange={(e) => { setFlag(key, e.target.value === 'inherit' ? undefined : e.target.value === 'on') }}
                className={selectClass}
              >
                <option value="inherit">{t('common.defaultValue', { value: onOffLabel(global[key]) })}</option>
                <option value="on">{t('common.on')}</option>
                <option value="off">{t('common.off')}</option>
              </select>
            </label>
          </Advanced>
        ))}

        {CHOICE_FLAGS.map(({ key, label, hint, wallpaperNote, fallback, options, advanced }) => (
          <Advanced key={key} inUse={!advanced || flags[key] !== undefined}>
            <div>
              <label className="flex items-center justify-between gap-2 text-xs text-gray-300" title={t(hint)}>
                <span>{t(label)}</span>
                <select
                  value={flags[key] ?? 'inherit'}
                  disabled={busy}
                  onChange={(e) => { setFlag(key, e.target.value === 'inherit' ? undefined : (e.target.value as EngineFlags[typeof key])) }
                  }
                  className={selectClass}
                >
                  <option value="inherit">
                    {t('common.defaultValue', {
                      value: optionLabel(options.find((o) => o.value === (global[key] ?? fallback))?.label ?? '')
                    })}
                  </option>
                  {options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {optionLabel(o.label)}
                    </option>
                  ))}
                </select>
              </label>
              {wallpaperNote && isChanged(flags[key], fallback) && (
                <p className="mt-1 flex gap-1.5 text-[11px] leading-snug text-amber-300">
                  <TriangleAlert size={12} className="mt-px shrink-0" />
                  {t(wallpaperNote)}
                </p>
              )}
            </div>
          </Advanced>
        ))}

        <label className="flex flex-col gap-1 text-xs text-gray-300">
          <span>{t('perf.fullscreenApps')}</span>
          <select
            value={flags.fullscreenPause ?? 'inherit'}
            disabled={busy}
            onChange={(e) => { setFlag('fullscreenPause', e.target.value === 'inherit' ? undefined : (e.target.value as FullscreenPauseMode)) }
            }
            className={selectClass}
          >
            <option value="inherit">
              {t('common.defaultValue', {
                value: t(FULLSCREEN_PAUSE_OPTIONS.find((o) => o.value === (global.fullscreenPause ?? 'default'))!.label)
              })}
            </option>
            {FULLSCREEN_PAUSE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {t(o.label)}
              </option>
            ))}
          </select>
        </label>

        <button
          onClick={() => { setShowAdvanced(!showAdvanced) }}
          className="self-start text-[11px] text-gray-500 hover:text-gray-300"
        >
          {t(showAdvanced ? 'settings.hideAdvanced' : 'settings.showAdvanced')}
        </button>
      </div>
    </SidebarSection>
  )
}
