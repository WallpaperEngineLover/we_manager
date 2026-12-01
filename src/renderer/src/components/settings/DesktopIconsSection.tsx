import { Download, Loader2, Monitor } from 'lucide-react'
import ToggleRow from '../common/ToggleRow'
import { t, translatedOr } from '../../i18n'
import type { DesktopIconsSettings } from './useDesktopIconsSettings'

interface Props {
  desktopIcons: DesktopIconsSettings
}

export default function DesktopIconsSection({ desktopIcons }: Props) {
  const {
    desktopIconsEnabled,
    desktopIconsStatus,
    desktopIconsInstall,
    desktopIconsAuto,
    handleDesktopIconsToggle,
    handleDesktopIconsInstall,
    handleDesktopIconsAutoToggle
  } = desktopIcons

  return (
    <div>
      <label className="block text-xs font-medium uppercase tracking-wide text-gray-500">
        {t('settings.desktopIcons')}
      </label>
      <p className="mt-1 text-xs text-gray-600">
        {t('settings.desktopIconsHint')}
      </p>
      <ToggleRow on={desktopIconsEnabled} onToggle={() => void handleDesktopIconsToggle()}>
        <span className="flex items-center gap-2 text-sm text-gray-300">
          <Monitor size={16} />
          {desktopIconsEnabled ? t('settings.desktopIconsOn') : t('settings.desktopIconsOff')}
        </span>
      </ToggleRow>
      <ToggleRow on={desktopIconsAuto} onToggle={() => void handleDesktopIconsAutoToggle()} hint={t('settings.desktopIconsAutoHint')}>
        <span className="text-sm text-gray-300">{t('settings.desktopIconsAuto')}</span>
      </ToggleRow>
      {desktopIconsStatus?.problem && (
        <p className="mt-2 text-xs text-amber-400">
          {t(`settings.desktopIcons_${desktopIconsStatus.problem}`)}
          {desktopIconsStatus.detail && <span className="block whitespace-pre-wrap text-gray-500">{desktopIconsStatus.detail}</span>}
          {desktopIconsStatus.command && (
            <code className="mt-1 block select-text text-gray-400">{desktopIconsStatus.command}</code>
          )}
        </p>
      )}
      {desktopIconsStatus?.command && (
        <button
          onClick={() => void handleDesktopIconsInstall()}
          disabled={desktopIconsInstall.busy}
          className="mt-2 flex items-center gap-2 rounded-lg bg-fg/5 px-4 py-2 text-sm text-gray-300 hover:bg-fg/10 disabled:opacity-50"
        >
          {desktopIconsInstall.busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
          {desktopIconsInstall.busy ? t('settings.desktopIconsInstalling') : t('settings.desktopIconsInstall')}
        </button>
      )}
      {desktopIconsInstall.error && (
        <p className="mt-2 whitespace-pre-wrap text-xs text-red-400">
          {translatedOr(`settings.desktopIconsInstall_${desktopIconsInstall.error}`,
            t('settings.desktopIconsInstallFailed', { error: desktopIconsInstall.error }))}
        </p>
      )}
    </div>
  )
}
