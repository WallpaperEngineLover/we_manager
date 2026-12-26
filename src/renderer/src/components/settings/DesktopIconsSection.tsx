import { Download, Loader2, Monitor } from 'lucide-react'
import ToggleRow from '../common/ToggleRow'
import { t, translatedOr } from '../../i18n'
import type { DesktopIconsSettings } from './useDesktopIconsSettings'
import { SectionTitle } from './SettingsCard'

interface Props {
  desktopIcons: DesktopIconsSettings
}

export default function DesktopIconsSection({ desktopIcons }: Props) {
  const { enabled, auto, afterQuit, desktopIconsStatus, desktopIconsInstall, handleDesktopIconsInstall } = desktopIcons

  return (
    <div>
      <SectionTitle title={t('settings.desktopIcons')} hint={t('settings.desktopIconsHint')} />
      <ToggleRow on={enabled.on} onToggle={() => void enabled.toggle()}>
        <span className="flex items-center gap-2 text-sm text-gray-300">
          <Monitor size={16} />
          {enabled.on ? t('settings.desktopIconsOn') : t('settings.desktopIconsOff')}
        </span>
      </ToggleRow>
      <ToggleRow on={auto.on} onToggle={() => void auto.toggle()} hint={t('settings.desktopIconsAutoHint')}>
        <span className="text-sm text-gray-300">{t('settings.desktopIconsAuto')}</span>
      </ToggleRow>
      <ToggleRow on={afterQuit.on} onToggle={() => void afterQuit.toggle()} hint={t('settings.desktopIconsAfterQuitHint')}>
        <span className="text-sm text-gray-300">{t('settings.desktopIconsAfterQuit')}</span>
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
