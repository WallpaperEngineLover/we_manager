import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { EngineFlags, FullscreenPauseMode } from '@shared/types'
import { isWlrootsStyle } from '@shared/desktop'
import { BOOLEAN_FLAGS, CHOICE_FLAGS, FULLSCREEN_PAUSE_OPTIONS, isChanged } from '../../constants/engineFlags'
import { useConfig } from '../../hooks/queries'
import Advanced from '../common/Advanced'
import CopyField from '../common/CopyField'
import Toggle from '../common/Toggle'
import { t, tn } from '../../i18n'
import { ChoiceFlagRow, FlagSwitch, PresetsSection } from './PerformanceParts'

interface Props {
  defaultFps: number | null
  onDefaultFpsChanged: (fps: number | null) => void
}

export default function PerformanceSettings({ defaultFps, onDefaultFpsChanged }: Props) {
  const queryClient = useQueryClient()
  const config = useConfig()
  const flags: EngineFlags = config?.engineFlags ?? {}
  const presets = config?.engineFlagPresets ?? []
  const { data: environment } = useQuery({
    queryKey: ['environment'],
    queryFn: () => window.electronAPI.wallpaper.detectEnvironment()
  })
  const desktopEnv = environment?.desktopEnv
  const wlroots = !!desktopEnv && isWlrootsStyle(desktopEnv)
  const waylandSession = environment?.displayServer === 'wayland'
  const { data: inputFiles = [] } = useQuery({
    queryKey: ['input-files'],
    queryFn: () => window.electronAPI.lwe.inputFiles(),
    enabled: wlroots
  })

  async function saveFlags(next: EngineFlags) {
    queryClient.setQueryData(['config'], { ...config!, engineFlags: next })
    await window.electronAPI.config.setEngineFlags(next)
    void queryClient.invalidateQueries({ queryKey: ['config'] })
  }

  const update = (patch: Partial<EngineFlags>) => { void saveFlags({ ...flags, ...patch }) }
  const windowed = !!flags.windowed && !flags.windowBackground

  return (
    <div>
      <label className="block text-xs font-medium uppercase tracking-wide text-gray-500">{t('perf.title')}</label>
      <p className="mt-1 text-xs text-gray-600">{t('perf.description')}</p>

      <div className="mt-3 space-y-2">
        {BOOLEAN_FLAGS.map(({ key, label, hint, recommended, advanced }) => (
          <Advanced key={key} inUse={!advanced || !!flags[key]}>
            <label className="flex cursor-pointer items-center gap-3" title={hint && t(hint)}>
              <Toggle on={!!flags[key]} onClick={() => { update({ [key]: !flags[key] }) }} />
              <span className="text-sm text-gray-300">{t(label)}</span>
              {recommended && <span className="rounded bg-green-500/15 px-1.5 py-0.5 text-[10px] font-medium text-green-400">{t('flags.recommended')}</span>}
            </label>
          </Advanced>
        ))}
        <Advanced inUse={windowed}>
          <FlagSwitch
            on={windowed}
            onToggle={() => { update({ windowed: !windowed, windowBackground: false }) }}
            label={t('perf.windowed')}
            hint={t('perf.windowedHint')}
          />
        </Advanced>
        <Advanced inUse={flags.windowBackground}>
          <FlagSwitch
            on={!!flags.windowBackground}
            onToggle={() => { update({ windowed: false, windowBackground: !flags.windowBackground }) }}
            label={t('perf.windowBackground')}
            hint={t('perf.windowBackgroundHint')}
          >
            {flags.windowBackground && waylandSession && (
              <p className="ml-12 mt-1 text-xs font-medium text-red-400">
                {t('perf.windowBackgroundWayland', { desktop: desktopEnv === 'kde' ? 'KDE Plasma' : (desktopEnv ?? 'Wayland') })}
              </p>
            )}
          </FlagSwitch>
        </Advanced>
        <Advanced inUse={flags.kdeBackgroundLayer}>
          {(desktopEnv === 'kde' || wlroots) && (
            <FlagSwitch
              on={!!flags.kdeBackgroundLayer}
              onToggle={() => { update({ kdeBackgroundLayer: !flags.kdeBackgroundLayer }) }}
              label={t('perf.backgroundLayer')}
              hint={desktopEnv === 'kde' ? `${t('perf.backgroundLayerHint')} ${t('perf.backgroundLayerKde')}` : t('perf.backgroundLayerHint')}
            >
              {flags.kdeBackgroundLayer && desktopEnv === 'kde' && waylandSession && (
                <p className="ml-12 mt-1 text-xs font-medium text-red-400">{t('perf.backgroundLayerKdeWarning')}</p>
              )}
            </FlagSwitch>
          )}
        </Advanced>
        <Advanced>
          {wlroots && inputFiles.length > 0 && (
            <div>
              <p className="text-sm text-gray-300">{t('perf.clickForwarding')}</p>
              <p className="mt-1 text-xs text-gray-600">
                {tn('perf.clickForwardingHint', { json: '{"leftDown":true}' })}
              </p>
              <div className="mt-2 space-y-1">
                {inputFiles.map((file) => (
                  <CopyField key={file.screen} label={file.screen === '*' ? t('common.allScreens') : file.screen} text={file.path} />
                ))}
              </div>
            </div>
          )}
        </Advanced>
        <label className="flex items-center gap-3 text-sm text-gray-300">
          <span>{t('perf.fullscreenApps')}</span>
          <select
            value={flags.fullscreenPause ?? 'default'}
            onChange={(e) => { update({ fullscreenPause: e.target.value as FullscreenPauseMode }) }}
            className="rounded-lg bg-fg/5 px-2 py-1.5 text-sm text-gray-200 outline-none"
          >
            {FULLSCREEN_PAUSE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {t(o.label)}
              </option>
            ))}
          </select>
        </label>
        {CHOICE_FLAGS.map((flag) => (
          <Advanced key={flag.key} inUse={!flag.advanced || isChanged(flags[flag.key], flag.fallback)}>
            <ChoiceFlagRow flag={flag} value={flags[flag.key]} onChange={(value) => { update({ [flag.key]: value }) }} />
          </Advanced>
        ))}
      </div>

      <PresetsSection flags={flags} presets={presets} defaultFps={defaultFps} saveFlags={saveFlags} onDefaultFpsChanged={onDefaultFpsChanged} />
    </div>
  )
}
