import { Upload } from 'lucide-react'
import { t } from '../../i18n'
import type { ConfigImport } from './useConfigImport'

interface Props {
  configImport: ConfigImport
}

export default function ConfigImportSection({ configImport }: Props) {
  const { importStatus, handleImportConfig } = configImport

  return (
    <div>
      <label className="block text-xs font-medium uppercase tracking-wide text-gray-500">
        {t('settings.weConfig')}
      </label>
      <p className="mt-1 text-xs text-gray-600">
        {t('settings.weConfigHint')}
      </p>
      <button
        onClick={() => void handleImportConfig()}
        className="mt-3 flex items-center gap-2 rounded-lg bg-fg/5 px-4 py-2 text-sm text-gray-300 hover:bg-fg/10"
      >
        <Upload size={14} />
        {t('settings.importConfig')}
      </button>
      {importStatus && (
        <p className="mt-2 text-xs text-gray-400">{importStatus}</p>
      )}
    </div>
  )
}
