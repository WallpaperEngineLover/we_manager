import { Archive, Shield, ThumbsUp, Unplug } from 'lucide-react'
import { DEFAULT_LOADER } from '@shared/loader'
import Advanced from '../common/Advanced'
import InstallFolderWarning from '../common/InstallFolderWarning'
import ToggleRow from '../common/ToggleRow'
import { useConfig } from '../../hooks/queries'
import { useWorkshopLock } from '../../hooks/useWorkshopLock'
import { t } from '../../i18n'
import { SavedFolderField } from './SavedFields'
import SettingsCard, { SectionTitle } from './SettingsCard'
import LibraryFoldersSettings from './LibraryFoldersSettings'
import FontSettings from './FontSettings'
import LedSettings from './LedSettings'
import FullscreenPauseIgnoreSettings from './FullscreenPauseIgnoreSettings'
import LoaderSettings from './LoaderSettings'
import WorkshopLockSettings from './WorkshopLockSettings'
import SubscribeFromListSettings from './SubscribeFromListSettings'
import type { LibrarySettings } from './useLibrarySettings'

interface Props {
  library: LibrarySettings
}

export default function LibraryPanel({ library }: Props) {
  const { workshopFolder, backupFolder, backupScanning, backupScanned, autoUnsubscribe, steamBlocked, keepVotes, steamIdentity, steamIdentitySaved, handleSteamIdentityChange } = library
  const config = useConfig()
  const workshopLock = useWorkshopLock()
  // a failed unlock leaves the folder locked with the setting already off
  const workshopLockInUse = workshopLock?.enabled || workshopLock?.locked
  const loader = config?.loader
  const loaderChanged = !!loader && Object.entries(DEFAULT_LOADER).some(([key, value]) => loader[key as keyof typeof DEFAULT_LOADER] !== value)

  return (
    <div className="settings-sections max-w-lg">
      <div>
        <SectionTitle title={t('setup.workshopFolder')} hint={t('settings.workshopPathHint')} />
        <SavedFolderField field={workshopFolder}>
          <InstallFolderWarning folder={workshopFolder.text} onUse={workshopFolder.edit} />
        </SavedFolderField>
      </div>

      <Advanced inUse={workshopLockInUse}>
        <WorkshopLockSettings />
      </Advanced>

      <Advanced>
        <SubscribeFromListSettings />
      </Advanced>

      <LibraryFoldersSettings />

      <FontSettings />

      <Advanced inUse={!!config?.fullscreenPauseIgnore?.length}>
        <FullscreenPauseIgnoreSettings />
      </Advanced>

      <Advanced inUse={config?.leds?.enabled}>
        <LedSettings />
      </Advanced>

      <Advanced inUse={loaderChanged}>
        <LoaderSettings />
      </Advanced>

      <div>
        <SectionTitle title={t('settings.backupFolder')} hint={t('settings.backupFolderHint')} />
        <SavedFolderField field={backupFolder} placeholder={t('settings.notConfigured')} busy={backupScanning} />
        {(backupScanning || backupScanned) && (
          <p className="mt-2 text-xs text-gray-400">{backupScanning ? t('folders.scanning') : backupScanned}</p>
        )}

        <ToggleRow on={autoUnsubscribe.on} onToggle={() => void autoUnsubscribe.toggle()} margin="mt-4">
          <span className="flex items-center gap-2 text-sm text-gray-300">
            <Archive size={16} />
            {t('settings.autoUnsubscribe')}
          </span>
        </ToggleRow>
      </div>

      <SettingsCard title={t('settings.steam')} hint={t('settings.steamHint')}>
        <ToggleRow on={steamBlocked.on} onToggle={() => void steamBlocked.toggle()} hint={t('settings.steamBlockHint')} margin="">
          <span className="flex items-center gap-2 text-sm text-gray-300">
            <Unplug size={16} />
            {t('settings.steamBlock')}
          </span>
        </ToggleRow>

        <ToggleRow on={keepVotes.on} onToggle={() => void keepVotes.toggle()} hint={t('settings.keepVotesHint')} margin="">
          <span className="flex items-center gap-2 text-sm text-gray-300">
            <ThumbsUp size={16} />
            {t('settings.keepVotes')}
          </span>
        </ToggleRow>

        <Advanced inUse={steamIdentity !== 'wallpaper-engine'}>
          <div>
            <div className="flex w-fit overflow-hidden rounded-lg text-sm">
              {(['wallpaper-engine', 'standalone'] as const).map((identity) => (
                <button
                  key={identity}
                  onClick={() => void handleSteamIdentityChange(identity)}
                  disabled={steamBlocked.on}
                  className={`flex items-center gap-2 px-3 py-2 transition-colors disabled:opacity-50 ${
                    steamIdentity === identity ? 'bg-accent-600 text-white' : 'bg-fg/5 text-gray-400 hover:text-gray-200'
                  }`}
                >
                  <Shield size={14} />
                  {t(identity === 'wallpaper-engine' ? 'settings.steamWe' : 'settings.steamOwn')}
                </button>
              ))}
            </div>
            {steamIdentitySaved && <p className="mt-2 text-xs text-green-400">{t('settings.steamSaved')}</p>}
            <p className="mt-2 text-xs text-gray-600">
              {t(steamIdentity === 'wallpaper-engine' ? 'settings.steamWeHint' : 'settings.steamOwnHint')}
            </p>
          </div>
        </Advanced>
      </SettingsCard>
    </div>
  )
}
