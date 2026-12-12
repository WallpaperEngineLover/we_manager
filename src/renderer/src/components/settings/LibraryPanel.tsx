import { FolderOpen, Save, Archive, Shield } from 'lucide-react'
import { DEFAULT_LOADER } from '@shared/loader'
import Advanced from '../common/Advanced'
import ToggleRow from '../common/ToggleRow'
import { useConfig } from '../../hooks/queries'
import { useWorkshopLock } from '../../hooks/useWorkshopLock'
import { t } from '../../i18n'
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
  const {
    workshopPath,
    setWorkshopPath,
    saved,
    setSaved,
    backupPath,
    setBackupPath,
    backupSaved,
    setBackupSaved,
    autoUnsubscribeAfterBackup,
    steamIdentity,
    steamIdentitySaved,
    handleBrowse,
    handleSave,
    handleBrowseBackup,
    handleSaveBackup,
    handleAutoUnsubscribeToggle,
    handleSteamIdentityChange
  } = library
  const config = useConfig()
  const workshopLock = useWorkshopLock()
  // a failed unlock leaves the folder locked with the setting already off
  const workshopLockInUse = workshopLock?.enabled || workshopLock?.locked
  const loader = config?.loader
  const loaderChanged = !!loader && Object.entries(DEFAULT_LOADER).some(([key, value]) => loader[key as keyof typeof DEFAULT_LOADER] !== value)

  return (
    <div className="settings-sections max-w-lg">
      <div>
        <label className="block text-xs font-medium uppercase tracking-wide text-gray-500">
          {t('setup.workshopFolder')}
        </label>
        <p className="mt-1 text-xs text-gray-600">
          {t('settings.workshopPathHint')}
        </p>
        <div className="mt-2 flex gap-2">
          <input
            type="text"
            value={workshopPath}
            onChange={(e) => {
              setWorkshopPath(e.target.value)
              setSaved(false)
            }}
            className="flex-1 rounded-lg bg-fg/5 px-3 py-2 text-sm text-gray-200 outline-none focus:ring-1 focus:ring-accent-500"
          />
          <button
            onClick={() => void handleBrowse()}
            className="flex items-center gap-2 rounded-lg bg-fg/5 px-3 py-2 text-sm text-gray-300 hover:bg-fg/10"
          >
            <FolderOpen size={16} />
            {t('common.browse')}
          </button>
        </div>
        <button
          onClick={() => void handleSave()}
          disabled={!workshopPath}
          className="mt-3 flex items-center gap-2 rounded-lg bg-accent-600 px-4 py-2 text-sm font-medium text-white hover:bg-accent-500 disabled:opacity-50"
        >
          <Save size={14} />
          {saved ? t('common.saved') : t('common.save')}
        </button>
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
        <label className="block text-xs font-medium uppercase tracking-wide text-gray-500">
          {t('settings.backupFolder')}
        </label>
        <p className="mt-1 text-xs text-gray-600">
          {t('settings.backupFolderHint')}
        </p>
        <div className="mt-2 flex gap-2">
          <input
            type="text"
            value={backupPath}
            onChange={(e) => {
              setBackupPath(e.target.value)
              setBackupSaved(false)
            }}
            placeholder={t('settings.notConfigured')}
            className="flex-1 rounded-lg bg-fg/5 px-3 py-2 text-sm text-gray-200 outline-none focus:ring-1 focus:ring-accent-500"
          />
          <button
            onClick={() => void handleBrowseBackup()}
            className="flex items-center gap-2 rounded-lg bg-fg/5 px-3 py-2 text-sm text-gray-300 hover:bg-fg/10"
          >
            <FolderOpen size={16} />
            {t('common.browse')}
          </button>
        </div>
        <button
          onClick={() => void handleSaveBackup()}
          disabled={!backupPath}
          className="mt-3 flex items-center gap-2 rounded-lg bg-accent-600 px-4 py-2 text-sm font-medium text-white hover:bg-accent-500 disabled:opacity-50"
        >
          <Save size={14} />
          {backupSaved ? t('common.saved') : t('common.save')}
        </button>

        <ToggleRow on={autoUnsubscribeAfterBackup} onToggle={() => void handleAutoUnsubscribeToggle()} margin="mt-4">
          <span className="flex items-center gap-2 text-sm text-gray-300">
            <Archive size={16} />
            {t('settings.autoUnsubscribe')}
          </span>
        </ToggleRow>
      </div>

      <Advanced inUse={steamIdentity !== 'wallpaper-engine'}>
        <div>
          <label className="block text-xs font-medium uppercase tracking-wide text-gray-500">
            {t('settings.steam')}
          </label>
          <p className="mt-1 text-xs text-gray-600">
            {t('settings.steamHint')}
          </p>

          <div className="mt-3 flex rounded-lg overflow-hidden text-sm w-fit">
            <button
              onClick={() => void handleSteamIdentityChange('wallpaper-engine')}
              className={`flex items-center gap-2 px-3 py-2 transition-colors ${
                steamIdentity === 'wallpaper-engine'
                  ? 'bg-accent-600 text-white'
                  : 'bg-fg/5 text-gray-400 hover:text-gray-200'
              }`}
            >
              <Shield size={14} />
              {t('settings.steamWe')}
            </button>
            <button
              onClick={() => void handleSteamIdentityChange('standalone')}
              className={`flex items-center gap-2 px-3 py-2 transition-colors ${
                steamIdentity === 'standalone'
                  ? 'bg-accent-600 text-white'
                  : 'bg-fg/5 text-gray-400 hover:text-gray-200'
              }`}
            >
              <Shield size={14} />
              {t('settings.steamOwn')}
            </button>
          </div>
          {steamIdentitySaved && (
            <p className="mt-2 text-xs text-green-400">{t('settings.steamSaved')}</p>
          )}
          <p className="mt-2 text-xs text-gray-600">
            {steamIdentity === 'wallpaper-engine' ? (
              <>
                {t('settings.steamWeHint')}
              </>
            ) : (
              <>
                {t('settings.steamOwnHint')}
              </>
            )}
          </p>
        </div>
      </Advanced>
    </div>
  )
}
