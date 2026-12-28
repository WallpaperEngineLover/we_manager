import { Lightbulb } from 'lucide-react'
import { validLedServer } from '@shared/leds'
import ToggleRow from '../common/ToggleRow'
import { useConfigSection } from '../../hooks/queries'
import { t } from '../../i18n'
import { compactInputClass } from '../common/inputClass'
import LedDevices from './LedDevices'
import LedEffectSettings from './LedEffectSettings'
import { SectionTitle, SettingField, textInputClass } from './SettingsCard'

export default function LedSettings() {
  const [leds, change] = useConfigSection(
    (cfg) => cfg.leds,
    (next) => window.electronAPI.config.setLeds(next)
  )

  if (!leds) return null
  const fromWallpaper = leds.source === 'wallpaper'
  const usedServer = validLedServer(leds.server)

  return (
    <div>
      <SectionTitle title={t('settings.leds')} hint={t('settings.ledsHint')} />
      <ToggleRow on={leds.enabled} onToggle={() => { change({ enabled: !leds.enabled }) }}>
        <span className="flex items-center gap-2 text-sm text-gray-300">
          <Lightbulb size={16} />
          {t('settings.ledsEnable')}
        </span>
      </ToggleRow>
      {leds.enabled && (
        <div className="mt-3 space-y-3">
          <label className="flex items-center gap-3 text-sm text-gray-300">
            {t('settings.ledsSource')}
            <select
              value={leds.source}
              onChange={(e) => { change({ source: e.target.value as typeof leds.source }) }}
              className={compactInputClass}
            >
              <option value="wallpaper">{t('settings.ledsSourceWallpaper')}</option>
              <option value="effect">{t('settings.ledsSourceEffect')}</option>
            </select>
          </label>
          {!fromWallpaper && <LedEffectSettings leds={leds} onChange={(effect) => { change({ effect }) }} />}
          <SettingField label={t('settings.ledsServer')}>
            <input
              type="text"
              value={leds.server}
              onChange={(e) => { change({ server: e.target.value }); }}
              className={`w-56 ${textInputClass}`}
            />
            {usedServer !== leds.server.trim() && <p className="mt-1 text-xs text-amber-400">{t('settings.ledsBadServer', { server: usedServer })}</p>}
          </SettingField>
          <SettingField label={t('settings.ledsBrightness', { value: leds.brightness })}>
            <input
              type="range"
              min={0}
              max={100}
              value={leds.brightness}
              onChange={(e) => { change({ brightness: parseInt(e.target.value, 10) }); }}
              className="w-56"
            />
          </SettingField>
          {fromWallpaper && (
            <ToggleRow on={leds.boost} onToggle={() => { change({ boost: !leds.boost }) }} margin="">
              <span className="text-sm text-gray-300">{t('settings.ledsBoost')}</span>
            </ToggleRow>
          )}
          <ToggleRow on={leds.reduceFps} onToggle={() => { change({ reduceFps: !leds.reduceFps }) }} margin="">
            <span className="text-sm text-gray-300">{t('settings.ledsReduceFps')}</span>
          </ToggleRow>
          {fromWallpaper && (
            <>
              <ToggleRow on={leds.scene} onToggle={() => { change({ scene: !leds.scene }) }} margin="">
                <span className="text-sm text-gray-300">{t('settings.ledsScene')}</span>
              </ToggleRow>
              <ToggleRow on={leds.video} onToggle={() => { change({ video: !leds.video }) }} margin="">
                <span className="text-sm text-gray-300">{t('settings.ledsVideo')}</span>
              </ToggleRow>
              <SettingField label={t('settings.ledsMonitor')}>
                <input
                  type="text"
                  value={leds.sourceMonitor}
                  placeholder="auto"
                  onChange={(e) => { change({ sourceMonitor: e.target.value }); }}
                  className={`w-56 ${textInputClass}`}
                />
              </SettingField>
            </>
          )}
          <LedDevices server={leds.server} devices={leds.devices} needsEngine={fromWallpaper} onChange={(devices) => { change({ devices }) }} />
          {fromWallpaper && <p className="text-xs text-gray-600">{t('settings.ledsApply')}</p>}
        </div>
      )}
    </div>
  )
}
