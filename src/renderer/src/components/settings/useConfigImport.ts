import { useState } from 'react'
import { useWeConfigImport } from '../../hooks/useWeConfigImport'
import { t } from '../../i18n'
import { ipcMessage } from '@shared/ipcError'

export function useConfigImport() {
  const [importStatus, setImportStatus] = useState<string | null>(null)
  const weImport = useWeConfigImport()

  async function handleImportConfig() {
    setImportStatus(null)
    try {
      const result = await weImport.pickAndImport()
      if (!result) return
      const done = t('settings.importedConfig', { folders: result.folders, playlists: result.playlists })
      setImportStatus(
        result.appRules.imported + result.appRules.skipped > 0
          ? `${done} ${t('settings.importedRules', { imported: result.appRules.imported, skipped: result.appRules.skipped })}`
          : done
      )
    } catch (err) {
      setImportStatus(t('setup.importFailed', { error: ipcMessage(err) }))
    }
  }

  return { importStatus, importing: weImport.importing, handleImportConfig }
}

export type ConfigImport = ReturnType<typeof useConfigImport>
