import ConfigImportSection from './ConfigImportSection'
import DesktopIconsSection from './DesktopIconsSection'
import FpsOptionsSection from './FpsOptionsSection'
import LweInstallSection from './LweInstallSection'
import type { ConfigImport } from './useConfigImport'
import type { DesktopIconsSettings } from './useDesktopIconsSettings'
import type { FpsSettings } from './useFpsSettings'
import type { LweSettings } from './useLweSettings'

interface Props {
  lwe: LweSettings
  fpsSettings: FpsSettings
  configImport: ConfigImport
  desktopIcons: DesktopIconsSettings
}

export default function EnginePanel({ lwe, fpsSettings, configImport, desktopIcons }: Props) {
  return (
    <div className="settings-sections max-w-lg">
      <LweInstallSection lwe={lwe} />

      <FpsOptionsSection fpsSettings={fpsSettings} />

      <ConfigImportSection configImport={configImport} />

      <DesktopIconsSection desktopIcons={desktopIcons} />
    </div>
  )
}
