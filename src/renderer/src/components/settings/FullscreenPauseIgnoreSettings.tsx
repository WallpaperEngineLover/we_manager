import { useEffect, useState } from 'react'
import { useConfigSection } from '../../hooks/queries'
import { t } from '../../i18n'
import { SectionTitle, textInputClass } from './SettingsCard'

export default function FullscreenPauseIgnoreSettings() {
  const [section, change] = useConfigSection(
    (cfg) => ({ ids: cfg.fullscreenPauseIgnore }),
    (next) => window.electronAPI.config.setFullscreenPauseIgnore(next.ids)
  )
  const [text, setText] = useState('')
  const saved = section?.ids.join('\n')

  useEffect(() => {
    if (saved !== undefined) setText(saved)
  }, [saved])

  if (!section) return null

  return (
    <div>
      <SectionTitle title={t('settings.fullscreenIgnore')} hint={t('settings.fullscreenIgnoreHint')} />
      <textarea
        value={text}
        rows={3}
        placeholder="mpv&#10;org.kde.krunner"
        onChange={(e) => { setText(e.target.value) }}
        onBlur={() => { change({ ids: text.split('\n').map((line) => line.trim()).filter(Boolean) }) }}
        className={`mt-2 w-72 ${textInputClass}`}
      />
      <p className="mt-1 text-xs text-gray-600">{t('settings.ledsApply')}</p>
    </div>
  )
}
