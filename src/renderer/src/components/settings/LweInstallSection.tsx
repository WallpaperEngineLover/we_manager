import { CheckCircle, Download, Loader2, Trash2 } from 'lucide-react'
import { t } from '../../i18n'
import Advanced from '../common/Advanced'
import PrimaryButton from '../common/PrimaryButton'
import { useConfig, useUpdateStatus } from '../../hooks/queries'
import LweKillSection from './LweKillSection'
import { LweEditorBlock, LweInstalledStatus, LweProgressLine, installButtonLabel } from './LweInstallParts'
import LweSourceBuild from './LweSourceBuild'
import type { LweSettings } from './useLweSettings'
import { SectionTitle } from './SettingsCard'

interface Props {
  lwe: LweSettings
}

export default function LweInstallSection({ lwe }: Props) {
  const {
    lweStatus,
    editorStatus,
    editorMsg,
    lweProgress,
    lweInstalling,
    prebuiltTarget,
    setShowSourceBuild,
    engineManaged,
    sourceBuildVisible,
    uninstalling,
    uninstallMsg,
    libnodeNeeded,
    isBusy,
    handleInstallPrebuilt,
    handleUninstallLwe,
    handleOpenEditor
  } = lwe
  const config = useConfig()
  const updates = useUpdateStatus()
  const latestInstalled =
    !!lweStatus?.version &&
    !lweStatus.incomplete &&
    lweStatus.asset === prebuiltTarget?.asset &&
    lweStatus.version === updates?.engineVersion &&
    updates.checked.engine &&
    !updates.engine &&
    lweProgress?.stage !== 'error'
  const sourceBuildInUse =
    prebuiltTarget?.supported === false ||
    libnodeNeeded ||
    !!(config?.lweRepoUrl || config?.lweRepoBranch || config?.lweCmakeArgs) ||
    !!(lweStatus?.installed && !lweStatus.version && !lweStatus.managedBy)

  return (
    <div>
      <SectionTitle title="linux-wallpaperengine" hint={t('settings.lweHint')} />

      {lweStatus === null ? (
        <p className="mt-3 text-xs text-gray-500">{t('settings.checking')}</p>
      ) : (
        <div className="mt-3 space-y-3">
          <LweInstalledStatus status={lweStatus} showOwner={!engineManaged} />

          {prebuiltTarget?.supported ? (
            <p className="text-xs text-gray-500">{t('settings.prebuiltBuild')} {prebuiltTarget.label}</p>
          ) : prebuiltTarget && (
            <p className={`text-xs ${engineManaged ? 'text-gray-500' : 'text-yellow-500/80'}`}>{prebuiltTarget.reason}</p>
          )}

          <div className="flex flex-wrap gap-2">
            {prebuiltTarget?.supported && (
              <PrimaryButton
                onClick={() => void handleInstallPrebuilt()}
                disabled={isBusy || latestInstalled}
                icon={latestInstalled ? CheckCircle : Download}
                busy={lweInstalling}
              >
                {installButtonLabel(lweStatus, lweInstalling, latestInstalled)}
              </PrimaryButton>
            )}
            {lweStatus.installed && !engineManaged && !lweStatus.managedBy && (
              <button
                onClick={() => void handleUninstallLwe()}
                disabled={isBusy}
                className="flex items-center gap-2 rounded-lg bg-red-600/20 px-4 py-2 text-sm text-red-400 hover:bg-red-600/30 disabled:opacity-50"
              >
                {uninstalling ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Trash2 size={14} />
                )}
                {uninstalling ? t('lwe.uninstalling') : t('lwe.uninstall')}
              </button>
            )}
          </div>
          {prebuiltTarget?.supported && !lweStatus.installed && (
            <p className="text-xs text-gray-600">
              {t('settings.prebuiltHint')}
            </p>
          )}
          {uninstallMsg && (
            <p className="text-xs text-gray-400">{uninstallMsg}</p>
          )}

          <LweEditorBlock editorStatus={editorStatus} editorMsg={editorMsg} handleOpenEditor={handleOpenEditor} engineInstalled={lweStatus.installed} />
        </div>
      )}

      <Advanced inUse={sourceBuildInUse}>
        {!engineManaged && (
          <button
            onClick={() => { setShowSourceBuild(!sourceBuildVisible) }}
            className="mt-4 text-xs text-gray-400 hover:text-gray-200"
          >
            {sourceBuildVisible ? '▾' : '▸'} {t('lwe.buildFromSource')}
          </button>
        )}

        {sourceBuildVisible && <LweSourceBuild lwe={lwe} />}
      </Advanced>

      {lweProgress && <LweProgressLine progress={lweProgress} />}

      <LweKillSection lwe={lwe} />
    </div>
  )
}
