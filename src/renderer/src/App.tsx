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
  const [defaultPath, setDefaultPath] = useState('')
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

  useEffect(() => {
    window.electronAPI.config.get().then((cfg) => {
      setDefaultPath(cfg.defaultWorkshopPath)
      setSetupDone(cfg.isConfigured)
    }).catch(console.error)
  }, [])

  useAppEvents()
  useEditorLaunch((assets) => {
    setActiveView('workshop')
    setCreatorFilter(null)
    setAssetRequest((prev) => ({ assets, serial: (prev?.serial ?? 0) + 1 }))
  }, setupDone === true)

  if (setupDone === null) return null

  if (!setupDone) {
    return (
      <ErrorBoundary>
        <SetupScreen defaultPath={defaultPath} onComplete={() => { setSetupDone(true) }} />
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
