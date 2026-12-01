import { useState, useEffect, useEffectEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import AppearanceSettings from './AppearanceSettings'
import CardBadgeSettings from './CardBadgeSettings'
import CardBorderSettings from './CardBorderSettings'
import DisplayPanel from './DisplayPanel'
import EnginePanel from './EnginePanel'
import LibraryPanel from './LibraryPanel'
import PerformancePanel from './PerformancePanel'
import SettingsTabs, { loadSettingsTab, saveSettingsTab, type SettingsTab } from './SettingsTabs'
import SystemPanel from './SystemPanel'
import TroubleshootingPanel from './TroubleshootingPanel'
import VideoDefaultsSettings from './VideoDefaultsSettings'
import type { AppConfigSnapshot as AppConfig } from '@shared/types'
import { useConfigImport } from './useConfigImport'
import { useDesktopIconsSettings } from './useDesktopIconsSettings'
import { useDisplaySettings } from './useDisplaySettings'
import { useFpsSettings } from './useFpsSettings'
import { useLibrarySettings } from './useLibrarySettings'
import { useLweSettings } from './useLweSettings'
import { useSystemSettings } from './useSystemSettings'
import { useTroubleshootingSettings } from './useTroubleshootingSettings'
import { t } from '../../i18n'

export default function SettingsView() {
  const queryClient = useQueryClient()
  const [generation, setGeneration] = useState(0)

  function reloadSettings() {
    for (const key of ['config', 'display-targets', 'screen-assignments', 'playlist-playback-state']) {
      void queryClient.invalidateQueries({ queryKey: [key] })
    }
    setGeneration((n) => n + 1)
  }

  return <SettingsPanels key={generation} onReset={reloadSettings} />
}

function SettingsPanels({ onReset }: { onReset: () => void }) {
  const library = useLibrarySettings()
  const lwe = useLweSettings()
  const fpsSettings = useFpsSettings()
  const configImport = useConfigImport()
  const desktopIcons = useDesktopIconsSettings()
  const display = useDisplaySettings()
  const system = useSystemSettings()
  const troubleshooting = useTroubleshootingSettings(onReset)

  const applyConfig = useEffectEvent((cfg: AppConfig) => {
    library.applyConfig(cfg)
    lwe.applyConfig(cfg)
    fpsSettings.applyConfig(cfg)
    display.applyConfig(cfg)
    system.applyConfig(cfg)
    troubleshooting.applyConfig(cfg)
  })

  useEffect(() => {
    window.electronAPI.config.get().then(applyConfig).catch(console.error)
  }, [])

  const [tab, setTab] = useState<SettingsTab>(loadSettingsTab)

  function changeTab(next: SettingsTab) {
    setTab(next)
    saveSettingsTab(next)
  }

  return (
    <div className="flex h-full flex-col md:flex-row">
      <SettingsTabs active={tab} onChange={changeTab} />

      <div className="flex-1 overflow-y-auto p-6">
        <h2 className="mb-6 text-lg font-semibold text-gray-100 md:hidden">{t('nav.settings')}</h2>

        {tab === 'appearance' && (
          <div className="settings-sections max-w-lg">
            <AppearanceSettings />

            <CardBorderSettings />

            <CardBadgeSettings />
          </div>
        )}

        {tab === 'videoDefaults' && (
          <div className="settings-sections max-w-lg">
            <VideoDefaultsSettings />
          </div>
        )}

        {tab === 'library' && <LibraryPanel library={library} />}

        {tab === 'engine' && (
          <EnginePanel lwe={lwe} fpsSettings={fpsSettings} configImport={configImport} desktopIcons={desktopIcons} />
        )}

        {tab === 'display' && <DisplayPanel display={display} />}

        {tab === 'performance' && <PerformancePanel fpsSettings={fpsSettings} />}

        {tab === 'system' && <SystemPanel system={system} />}

        {tab === 'troubleshooting' && <TroubleshootingPanel troubleshooting={troubleshooting} />}

      </div>
    </div>
  )
}
