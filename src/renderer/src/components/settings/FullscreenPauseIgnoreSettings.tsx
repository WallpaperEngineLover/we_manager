import { useEffect, useState } from 'react'
import { useConfigSection } from '../../hooks/queries'
import { t } from '../../i18n'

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
      <label className="block text-xs font-medium uppercase tracking-wide text-gray-500">
        {t('settings.fullscreenIgnore')}
      </label>
      <p className="mt-1 text-xs text-gray-600">{t('settings.fullscreenIgnoreHint')}</p>
      <textarea
        value={text}
        rows={3}
        placeholder="mpv&#10;org.kde.krunner"
        onChange={(e) => { setText(e.target.value) }}
        onBlur={() => { change({ ids: text.split('\n').map((line) => line.trim()).filter(Boolean) }) }}
        className="mt-2 w-72 rounded-lg bg-fg/5 px-3 py-2 text-sm text-gray-200 outline-none focus:ring-1 focus:ring-accent-500"
      />
      <p className="mt-1 text-xs text-gray-600">{t('settings.ledsApply')}</p>
    </div>
  )
}
