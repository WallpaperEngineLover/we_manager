import { Gauge, TriangleAlert } from 'lucide-react'
import type { EngineFlags, FullscreenPauseMode, WallpaperEngineFlags, WallpaperMeta } from '@shared/types'
import { ENGINE_CHOICE_DEFAULTS, hasEngineFlags, isChosen, normalizeWallpaperFlags } from '@shared/engineFlags'
import { BOOLEAN_FLAGS, CHOICE_FLAGS, FULLSCREEN_PAUSE_OPTIONS, optionLabel, presetName } from '../../../constants/engineFlags'
import { useConfig } from '../../../hooks/queries'
import { setShowAdvanced, useShowAdvanced } from '../../../hooks/useAdvancedSettings'
import { useDraftCommit } from './useDraftCommit'
import { t } from '../../../i18n'
import Advanced from '../Advanced'
import { Options } from '../FormFields'
import SidebarSection, { CustomBadge } from './SidebarSection'

type Patch = Pick<WallpaperMeta, 'engineFlags' | 'fpsOverride'>

interface Props {
  id: string
  flags?: WallpaperEngineFlags
  onChange: (patch: Patch) => Promise<void>
}

const selectClass = 'rounded bg-fg/5 px-1.5 py-1 text-xs text-gray-200 outline-none focus:ring-1 focus:ring-accent-500'

const onOff = (value: boolean | undefined) => (value ? 'on' : 'off')
const onOffLabel = (value: boolean | undefined) => (value ? t('common.on') : t('common.off'))

export default function EngineFlagsSection({ id, flags: saved, onChange }: Props) {
  // a preset's FPS goes along with its flags, so that a playing wallpaper is applied again only once
  const edit = useDraftCommit<Patch>(id, { engineFlags: saved }, onChange)
  const flags = edit.value.engineFlags ?? {}
  const showAdvanced = useShowAdvanced()

  const config = useConfig()
  const global = config?.engineFlags ?? {}
  const presets = config?.engineFlagPresets ?? []

  function setFlag<K extends keyof WallpaperEngineFlags>(key: K, value: WallpaperEngineFlags[K] | undefined) {
    const next = { ...flags, [key]: value }
    if (value === undefined) delete next[key]
    edit.commit({ ...edit.value, engineFlags: normalizeWallpaperFlags(next) })
  }

  function applyPreset(presetId: string) {
    const preset = presets.find((p) => p.id === presetId)
    if (!preset) return
    const presetFlags = normalizeWallpaperFlags(preset.flags)
    const fps: Patch = preset.fps === undefined ? {} : { fpsOverride: preset.fps ?? undefined }
    // engine flags in a patch apply a playing wallpaper again, so they only go in when the preset has some for a wallpaper
    if (presetFlags) edit.commit({ ...edit.value, ...fps, engineFlags: { ...flags, ...presetFlags } })
    else if (preset.fps !== undefined) void onChange(fps)
  }

  return (
    <SidebarSection icon={Gauge} title={t('perf.title')} busy={edit.committing} badge={hasEngineFlags(flags) && <CustomBadge />}>
      <div className="mt-2 flex flex-col gap-2">
        <p className="text-[11px] text-gray-600">{t('perf.overrideHint')}</p>

        <div className="flex items-center gap-2">
          <select
            value=""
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
              onClick={() => { edit.commit({ ...edit.value, engineFlags: undefined }) }}
              className="rounded bg-fg/5 px-2 py-1 text-xs text-gray-400 hover:bg-fg/10"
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

        {CHOICE_FLAGS.map(({ key, label, hint, wallpaperNote, options, advanced }) => (
          <Advanced key={key} inUse={!advanced || flags[key] !== undefined}>
            <div>
              <label className="flex items-center justify-between gap-2 text-xs text-gray-300" title={t(hint)}>
                <span>{t(label)}</span>
                <select
                  value={flags[key] ?? 'inherit'}
                  onChange={(e) => { setFlag(key, e.target.value === 'inherit' ? undefined : (e.target.value as EngineFlags[typeof key])) }
                  }
                  className={selectClass}
                >
                  <option value="inherit">
                    {t('common.defaultValue', {
                      value: optionLabel(options.find((o) => o.value === (global[key] ?? ENGINE_CHOICE_DEFAULTS[key]))?.label ?? '')
                    })}
                  </option>
                  <Options options={options} text={optionLabel} />
                </select>
              </label>
              {wallpaperNote && isChosen(key, flags[key]) && (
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
            onChange={(e) => { setFlag('fullscreenPause', e.target.value === 'inherit' ? undefined : (e.target.value as FullscreenPauseMode)) }
            }
            className={selectClass}
          >
            <option value="inherit">
              {t('common.defaultValue', {
                value: t(FULLSCREEN_PAUSE_OPTIONS.find((o) => o.value === (global.fullscreenPause ?? 'default'))!.label)
              })}
            </option>
            <Options options={FULLSCREEN_PAUSE_OPTIONS} text={t} />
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
