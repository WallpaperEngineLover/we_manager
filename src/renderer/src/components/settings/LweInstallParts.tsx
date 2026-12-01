import { CheckCircle, XCircle, Loader2, PenLine } from 'lucide-react'
import type { LweStatus } from '@shared/types'
import { t } from '../../i18n'
import type { LweSettings } from './useLweSettings'

type EditorProps = Pick<LweSettings, 'editorStatus' | 'editorMsg' | 'handleOpenEditor'> & { engineInstalled: boolean }

export function LweEditorBlock({ editorStatus, editorMsg, handleOpenEditor, engineInstalled }: EditorProps) {
  if (!editorStatus) return null
  return (
    <div className="space-y-2 border-t border-fg/10 pt-3">
      <label className="block text-xs font-medium uppercase tracking-wide text-gray-500">{t('settings.editor')}</label>
      <p className="text-xs text-gray-600">{t('settings.editorHint')}</p>
      {editorStatus.installed ? (
        <>
          <div className="flex items-center gap-2 text-sm text-green-400">
            <CheckCircle size={16} />
            {t('settings.editorInstalled')}
          </div>
          <button
            onClick={() => void handleOpenEditor()}
            className="flex items-center gap-2 rounded-lg bg-accent-600 px-4 py-2 text-sm font-medium text-white hover:bg-accent-500"
          >
            <PenLine size={14} />
            {t('settings.editorOpen')}
          </button>
        </>
      ) : (
        <p className="text-xs text-yellow-500/80">{t(engineInstalled ? 'settings.editorMissing' : 'settings.editorNeedsEngine')}</p>
      )}
      {editorMsg && <p className="text-xs text-red-400">{editorMsg}</p>}
    </div>
  )
}

export function LweProgressLine({ progress }: { progress: NonNullable<LweSettings['lweProgress']> }) {
  const running = progress.stage !== 'error' && progress.stage !== 'done'
  return (
    <div className="mt-3 space-y-2">
      <div className="flex items-center gap-2">
        {progress.stage === 'error' ? (
          <XCircle size={14} className="text-red-400 shrink-0" />
        ) : progress.stage === 'done' ? (
          <CheckCircle size={14} className="text-green-400 shrink-0" />
        ) : (
          <Loader2 size={14} className="animate-spin text-accent-400 shrink-0" />
        )}
        <p className="text-xs text-gray-300 whitespace-pre-wrap break-all">{progress.message}</p>
      </div>
      {running && (
        <div className="h-1.5 w-full rounded-full bg-fg/5">
          <div className="h-full rounded-full bg-accent-500 transition-all duration-300" style={{ width: `${progress.percentage}%` }} />
        </div>
      )}
    </div>
  )
}

export function LweInstalledStatus({ status, showOwner }: { status: LweStatus; showOwner: boolean }) {
  if (!status.installed) {
    return (
      <div className="flex items-center gap-2 text-sm text-yellow-400">
        <XCircle size={16} />
        {t('settings.notInstalled')}
      </div>
    )
  }
  return (
    <>
      <div className="flex items-center gap-2 text-sm text-green-400">
        <CheckCircle size={16} />
        {t('settings.installed')}{status.version ? ` (${status.version})` : ''}
      </div>
      {status.path && <p className="text-xs text-gray-500">{t('settings.path')} {status.path}</p>}
      {status.managedBy && showOwner && <p className="text-xs text-gray-500">{t('settings.installedBy')} {status.managedBy}</p>}
    </>
  )
}

export function installButtonLabel(status: LweStatus, installing: boolean): string {
  if (installing) return t('gnome.installing')
  if (!status.installed) return t('lwe.downloadInstall')
  return status.version ? t('lwe.update') : t('lwe.switchPrebuilt')
}
