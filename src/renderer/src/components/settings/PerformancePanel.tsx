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

  return (
    <div className="settings-sections max-w-lg">
      <PerformanceSettings
        defaultFps={defaultFps ? Number(defaultFps) : null}
        onDefaultFpsChanged={(fps) => { setDefaultFps(fps != null ? String(fps) : '') }}
      />

      <AutomuteIgnoreSettings />

      <AudioInputSettings />

      <ProfileSettings />

      <AppRuleSettings />

      <ScheduleSettings />
    </div>
  )
}
