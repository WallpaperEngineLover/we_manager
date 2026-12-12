import { engineFlagArgs } from '@shared/engineFlags'
import Advanced from '../common/Advanced'
import { useAppRules, useAutomuteIgnored, useConfig, useProfiles } from '../../hooks/queries'
import AutomuteIgnoreSettings from './AutomuteIgnoreSettings'
import PerformanceSettings from './PerformanceSettings'
import ScheduleSettings from './ScheduleSettings'
import AppRuleSettings from './AppRuleSettings'
import ProfileSettings from './ProfileSettings'
import AudioInputSettings from './AudioInputSettings'
import type { FpsSettings } from './useFpsSettings'

interface Props {
  fpsSettings: FpsSettings
}

export default function PerformancePanel({ fpsSettings }: Props) {
  const { defaultFps, setDefaultFps } = fpsSettings
  const flags = useConfig()?.engineFlags
  const automuteIgnored = useAutomuteIgnored().length > 0
  const hasProfiles = useProfiles().length > 0
  const hasAppRules = useAppRules().length > 0
  const { audioInput, audioInputVolume, audioInputThreshold } = flags ?? {}
  const audioInputChanged = engineFlagArgs({ audioInput, audioInputVolume, audioInputThreshold }).length > 0

  return (
    <div className="settings-sections max-w-lg">
      <PerformanceSettings
        defaultFps={defaultFps ? Number(defaultFps) : null}
        onDefaultFpsChanged={(fps) => { setDefaultFps(fps != null ? String(fps) : '') }}
      />

      <Advanced inUse={automuteIgnored}>
        <AutomuteIgnoreSettings />
      </Advanced>

      <Advanced inUse={audioInputChanged}>
        <AudioInputSettings />
      </Advanced>

      <Advanced inUse={hasProfiles}>
        <ProfileSettings />
      </Advanced>

      <Advanced inUse={hasAppRules}>
        <AppRuleSettings />
      </Advanced>

      <ScheduleSettings />
    </div>
  )
}
