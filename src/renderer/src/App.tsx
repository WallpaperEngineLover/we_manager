import { useState, useEffect } from 'react'
import SetupScreen from './components/setup/SetupScreen'
import { AppLayout, ErrorBoundary, type View } from './components/layout/AppParts'
import { useConfig } from './hooks/queries'
import { useAppEvents, useEditorLaunch } from './hooks/useAppEvents'
import { applyAppearance, onSystemThemeChange } from './utils/appearance'
import { currentLanguage, setLanguage } from './i18n'

export default function App() {
  const [activeView, setActiveView] = useState<View>('workshop')
  const [setupDone, setSetupDone] = useState<boolean | null>(null)
  const [creatorFilter, setCreatorFilter] = useState<string | null>(null)
  const [assetRequest, setAssetRequest] = useState<{ assets: 'asset' | 'script'; serial: number } | null>(null)

  function browseCreator(steamId: string) {
    setCreatorFilter(steamId)
    setActiveView('workshop')
  }

  const config = useConfig()
  const language = config?.uiLanguage ?? currentLanguage()
  setLanguage(language)

  useEffect(() => {
    if (!config) return
    const apply = (): void => { applyAppearance(config.appearance, config.windowTranslucent) }
    apply()
    return onSystemThemeChange(apply)
  }, [config])

  // decided once: the setup itself saves the folder in its first step
  if (config && setupDone === null) setSetupDone(config.workshopPath !== null)

  useAppEvents()
  useEditorLaunch((assets) => {
    setActiveView('workshop')
    setCreatorFilter(null)
    setAssetRequest((prev) => ({ assets, serial: (prev?.serial ?? 0) + 1 }))
  }, setupDone === true)

  if (!config || setupDone === null) return null

  if (!setupDone) {
    return (
      <ErrorBoundary>
        <SetupScreen defaultPath={config.defaultWorkshopPath} onComplete={() => { setSetupDone(true) }} />
      </ErrorBoundary>
    )
  }

  return (
    <ErrorBoundary>
      <AppLayout
        language={language}
        view={activeView}
        onNavigate={setActiveView}
        assetRequest={assetRequest}
        creatorFilter={creatorFilter}
        onClearCreatorFilter={() => { setCreatorFilter(null) }}
        onBrowseCreator={browseCreator}
      />
    </ErrorBoundary>
  )
}
