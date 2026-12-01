import { useState } from 'react'
import { t } from '../../i18n'

export function useConfigImport() {
  const [importStatus, setImportStatus] = useState<string | null>(null)

  async function handleImportConfig() {
    setImportStatus(null)
    try {
      const filePath = await window.electronAPI.config.pickFile()
      if (!filePath) return
      const result = await window.electronAPI.config.importWE(filePath)
      const done = t('settings.importedConfig', { folders: result.folders, playlists: result.playlists })
      setImportStatus(
        result.appRules.imported + result.appRules.skipped > 0
          ? `${done} ${t('settings.importedRules', { imported: result.appRules.imported, skipped: result.appRules.skipped })}`
          : done
      )
    } catch (err) {
      setImportStatus(t('setup.importFailed', { error: (err as Error).message }))
    }
  }

  return { importStatus, handleImportConfig }
}

export type ConfigImport = ReturnType<typeof useConfigImport>
