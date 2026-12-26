import { useState, useEffect, useEffectEvent, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import AppearanceSettings from './AppearanceSettings'
import CardBadgeSettings from './CardBadgeSettings'
import CardBorderSettings from './CardBorderSettings'
import DisplayPanel from './DisplayPanel'
import EnginePanel from './EnginePanel'
import LibraryPanel from './LibraryPanel'
import PerformancePanel from './PerformancePanel'
import SettingsSearch from './SettingsSearch'
import SettingsTabs, { loadSettingsTab, saveSettingsTab, type SettingsTab } from './SettingsTabs'
import SystemPanel from './SystemPanel'
import TroubleshootingPanel from './TroubleshootingPanel'
import VideoDefaultsSettings from './VideoDefaultsSettings'
import type { AppConfigSnapshot as AppConfig } from '@shared/types'
import { SearchInput } from '../common/GridControls'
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

  const [query, setQuery] = useState('')

  function changeTab(next: SettingsTab) {
    setQuery('')
    setTab(next)
    saveSettingsTab(next)
  }

  function renderPanel(id: SettingsTab): ReactNode {
    switch (id) {
      case 'appearance':
        return (
          <div className="settings-sections max-w-lg">
            <AppearanceSettings />

            <CardBorderSettings />

            <CardBadgeSettings />
          </div>
        )
      case 'videoDefaults':
        return (
          <div className="settings-sections max-w-lg">
            <VideoDefaultsSettings />
          </div>
        )
      case 'library':
        return <LibraryPanel library={library} />
      case 'engine':
        return <EnginePanel lwe={lwe} fpsSettings={fpsSettings} configImport={configImport} desktopIcons={desktopIcons} />
      case 'display':
        return <DisplayPanel display={display} />
      case 'performance':
        return <PerformancePanel fpsSettings={fpsSettings} />
      case 'system':
        return <SystemPanel system={system} />
      case 'troubleshooting':
        return <TroubleshootingPanel troubleshooting={troubleshooting} />
    }
  }

  const searching = query.trim() !== ''

  return (
    <div className="flex h-full flex-col md:flex-row">
      <SettingsTabs active={searching ? null : tab} onChange={changeTab} />

      <div className="flex-1 overflow-y-auto p-6">
        <h2 className="mb-6 text-lg font-semibold text-gray-100 md:hidden">{t('nav.settings')}</h2>

        <div className="mb-4 flex max-w-lg">
          <SearchInput value={query} placeholder={t('settings.search')} onChange={setQuery} />
        </div>

        {searching ? <SettingsSearch query={query} panel={renderPanel} /> : renderPanel(tab)}
      </div>
    </div>
  )
}
