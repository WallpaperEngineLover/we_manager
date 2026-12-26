import { AlertTriangle } from 'lucide-react'
import { workshopFolderInsteadOfInstall } from '@shared/weConfig'
import { t } from '../../i18n'

interface Props {
  folder: string
  onUse: (workshopFolder: string) => void
}

export default function InstallFolderWarning({ folder, onUse }: Props) {
  const workshopFolder = workshopFolderInsteadOfInstall(folder)
  if (!workshopFolder) return null

  return (
    <div className="mt-2 rounded-lg bg-amber-600/15 px-3 py-2 text-xs text-amber-300 ring-1 ring-amber-500/30">
      <p className="flex items-start gap-2">
        <AlertTriangle size={14} className="mt-0.5 shrink-0" />
        {t('setup.installFolderPicked')}
      </p>
      <button
        onClick={() => onUse(workshopFolder)}
        className="mt-2 break-all rounded-md bg-amber-500/20 px-2 py-1 text-left font-mono text-amber-200 hover:bg-amber-500/30"
      >
        {t('setup.useWorkshopFolder', { path: workshopFolder })}
      </button>
    </div>
  )
}
