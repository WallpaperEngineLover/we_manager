import { useQuery } from '@tanstack/react-query'
import type { EngineFlags, FullscreenPauseMode } from '@shared/types'
import { isWlrootsStyle } from '@shared/desktop'
import { isChosen } from '@shared/engineFlags'
import { BOOLEAN_FLAGS, CHOICE_FLAGS, FULLSCREEN_PAUSE_OPTIONS } from '../../constants/engineFlags'
import { useConfig, useEngineFlags } from '../../hooks/queries'
import Advanced from '../common/Advanced'
import CopyField from '../common/CopyField'
import { Options } from '../common/FormFields'
import ToggleRow from '../common/ToggleRow'
import { inputClass } from '../common/inputClass'
import { t, tn } from '../../i18n'
import { ChoiceFlagRow, FlagSwitch, PresetsSection } from './PerformanceParts'
import { SectionTitle } from './SettingsCard'

export default function PerformanceSettings() {
  const config = useConfig()
  const { flags, update: save, replace } = useEngineFlags()
  const update = (patch: EngineFlags) => { void save(patch) }
  const presets = config?.engineFlagPresets ?? []
  const desktopEnv = config?.desktopEnv
  const wlroots = !!desktopEnv && isWlrootsStyle(desktopEnv)
  const waylandSession = config?.displayServer === 'wayland'
  const { data: inputFiles = [] } = useQuery({
    queryKey: ['input-files'],
    queryFn: () => window.electronAPI.lwe.inputFiles(),
    enabled: wlroots
  })

  const windowed = !!flags.windowed && !flags.windowBackground

  return (
    <div>
      <SectionTitle title={t('perf.title')} hint={t('perf.description')} />

      <div className="mt-3 space-y-2">
        {BOOLEAN_FLAGS.map(({ key, label, hint, recommended, advanced }) => (
          <Advanced key={key} inUse={!advanced || !!flags[key]}>
            <ToggleRow on={!!flags[key]} onToggle={() => { update({ [key]: !flags[key] }) }} margin="" title={hint && t(hint)}>
              <span className="text-sm text-gray-300">{t(label)}</span>
              {recommended && <span className="rounded bg-green-500/15 px-1.5 py-0.5 text-[10px] font-medium text-green-400">{t('flags.recommended')}</span>}
            </ToggleRow>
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
            className={inputClass}
          >
            <Options options={FULLSCREEN_PAUSE_OPTIONS} text={t} />
          </select>
        </label>
        {CHOICE_FLAGS.map((flag) => (
          <Advanced key={flag.key} inUse={!flag.advanced || isChosen(flag.key, flags[flag.key])}>
            <ChoiceFlagRow flag={flag} value={flags[flag.key]} onChange={(value) => { update({ [flag.key]: value }) }} />
          </Advanced>
        ))}
      </div>

      <PresetsSection flags={flags} presets={presets} defaultFps={config?.defaultFps ?? null} saveFlags={replace} />
    </div>
  )
}
