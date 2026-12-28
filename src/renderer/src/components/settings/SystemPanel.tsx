import { LayoutGrid, Power } from 'lucide-react'
import ToggleRow from '../common/ToggleRow'
import CopyField from '../common/CopyField'
import { usePlaylists } from '../../hooks/queries'
import { t } from '../../i18n'
import UpdateSettings from './UpdateSettings'
import LanSyncSettings from './LanSyncSettings'
import HotkeySettings from './HotkeySettings'
import { SectionTitle, textInputClass } from './SettingsCard'
import type { SystemSettings } from './useSystemSettings'

interface Props {
  system: SystemSettings
}

export default function SystemPanel({ system }: Props) {
  const {
    tray,
    autostartSupported,
    autostartCompositorLine,
    autostartEnabled,
    autostartMinimized,
    autostartPlaylistId,
    saveAutostart
  } = system
  const playlists = usePlaylists()

  return (
    <div className="settings-sections max-w-lg">
      <div>
        <SectionTitle title={t('settings.trayStartup')} hint={t('settings.trayStartupHint')} />

        <ToggleRow on={tray.on} onToggle={() => void tray.toggle()}>
          <span className="flex items-center gap-2 text-sm text-gray-300">
            <LayoutGrid size={16} />
            {t('settings.trayEnable')}
          </span>
        </ToggleRow>

        <div className="mt-4 space-y-3">
          <ToggleRow on={autostartEnabled} onToggle={() => void (autostartSupported && saveAutostart({ autostartEnabled: !autostartEnabled }))} disabled={!autostartSupported} margin="">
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

          <ToggleRow
            on={autostartMinimized}
            onToggle={() => void saveAutostart({ autostartMinimized: !autostartMinimized })}
            disabled={!tray.on || !autostartEnabled}
            margin="pl-12"
          >
            <span className="text-sm text-gray-300">
              {t('settings.startMinimized')}
              {!tray.on && <span className="text-gray-600"> {t('settings.enableTrayFirst')}</span>}
            </span>
          </ToggleRow>

          <div className="pl-12">
            <label className="block text-xs text-gray-400 mb-1">{t('settings.autoplay')}</label>
            <select
              value={autostartPlaylistId ?? ''}
              onChange={(e) => void saveAutostart({ autostartPlaylistId: e.target.value || null })}
              className={`w-56 ${textInputClass}`}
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
