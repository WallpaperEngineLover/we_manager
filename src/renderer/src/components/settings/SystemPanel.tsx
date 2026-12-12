import { LayoutGrid, Power } from 'lucide-react'
import Toggle from '../common/Toggle'
import ToggleRow from '../common/ToggleRow'
import CopyField from '../common/CopyField'
import { t } from '../../i18n'
import UpdateSettings from './UpdateSettings'
import LanSyncSettings from './LanSyncSettings'
import HotkeySettings from './HotkeySettings'
import type { SystemSettings } from './useSystemSettings'

interface Props {
  system: SystemSettings
}

export default function SystemPanel({ system }: Props) {
  const {
    trayEnabled,
    autostartSupported,
    autostartCompositorLine,
    autostartEnabled,
    autostartMinimized,
    autostartPlaylistId,
    playlists,
    handleTrayToggle,
    saveAutostart
  } = system

  return (
    <div className="settings-sections max-w-lg">
      <div>
        <label className="block text-xs font-medium uppercase tracking-wide text-gray-500">
          {t('settings.trayStartup')}
        </label>
        <p className="mt-1 text-xs text-gray-600">
          {t('settings.trayStartupHint')}
        </p>

        <ToggleRow on={trayEnabled} onToggle={() => void handleTrayToggle()}>
          <span className="flex items-center gap-2 text-sm text-gray-300">
            <LayoutGrid size={16} />
            {t('settings.trayEnable')}
          </span>
        </ToggleRow>

        <div className="mt-4 space-y-3">
          <ToggleRow on={autostartEnabled} onToggle={() => void (autostartSupported && saveAutostart({ enabled: !autostartEnabled }))} disabled={!autostartSupported} margin="">
            <span className="flex items-center gap-2 text-sm text-gray-300">
              <Power size={16} />
              {t('settings.autostart')}
            </span>
          </ToggleRow>
          {!autostartSupported && (
            <p className="text-xs text-yellow-500/80">
              {t('settings.autostartDev')}
            </p>
          )}
          {autostartCompositorLine && (
            <div className="space-y-1.5">
              <p className="text-xs text-gray-500">
                {t('settings.autostartCompositor')}
              </p>
              <CopyField text={autostartCompositorLine} />
            </div>
          )}

          <label className="flex items-center gap-3 cursor-pointer pl-12">
            <Toggle
              on={autostartMinimized}
              onClick={() => void saveAutostart({ minimized: !autostartMinimized })}
              disabled={!trayEnabled || !autostartEnabled}
            />
            <span className="text-sm text-gray-300">
              {t('settings.startMinimized')}
              {!trayEnabled && <span className="text-gray-600"> {t('settings.enableTrayFirst')}</span>}
            </span>
          </label>

          <div className="pl-12">
            <label className="block text-xs text-gray-400 mb-1">{t('settings.autoplay')}</label>
            <select
              value={autostartPlaylistId ?? ''}
              onChange={(e) => void saveAutostart({ playlistId: e.target.value || null })}
              className="w-56 rounded-lg bg-fg/5 px-3 py-2 text-sm text-gray-200 outline-none focus:ring-1 focus:ring-accent-500"
            >
              <option value="">{t('settings.none')}</option>
              {playlists.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <HotkeySettings />

      <UpdateSettings />
      <LanSyncSettings />
    </div>
  )
}
