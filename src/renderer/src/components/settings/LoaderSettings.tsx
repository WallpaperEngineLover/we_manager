import { Gauge } from 'lucide-react'
import { MAX_LOADER_THREADS, clampLoaderThreads } from '@shared/loader'
import DraftInput from '../common/DraftInput'
import ToggleRow from '../common/ToggleRow'
import { useConfigSection } from '../../hooks/queries'
import { t } from '../../i18n'
import { SectionTitle, textInputClass } from './SettingsCard'

export default function LoaderSettings() {
  const [loader, change] = useConfigSection(
    (cfg) => cfg.loader,
    (next) => window.electronAPI.config.setLoader(next)
  )

  if (!loader) return null

  const workersOff = !loader.textures

  return (
    <div>
      <SectionTitle title={t('settings.loader')} hint={t('settings.loaderHint')} />
      <ToggleRow on={loader.textures} onToggle={() => { change({ textures: !loader.textures }) }}>
        <span className="flex items-center gap-2 text-sm text-gray-300">
          <Gauge size={16} />
          {t('settings.loaderTextures')}
        </span>
      </ToggleRow>
      <ToggleRow
        on={loader.shaders && !workersOff}
        onToggle={() => { change({ shaders: !loader.shaders }) }}
        disabled={workersOff}
        title={workersOff ? t('settings.loaderNeedsTextures') : undefined}
      >
        <span className="flex items-center gap-2 text-sm text-gray-300">
          <Gauge size={16} />
          {t('settings.loaderShaders')}
        </span>
      </ToggleRow>
      <div className="mt-3" title={workersOff ? t('settings.loaderNeedsTextures') : undefined}>
        <label className="block text-xs text-gray-400 mb-1">{t('settings.loaderThreads')}</label>
        <DraftInput
          type="number"
          min={0}
          max={MAX_LOADER_THREADS}
          saved={String(loader.threads)}
          commit={(text) => { change({ threads: clampLoaderThreads(parseInt(text, 10)) }) }}
          disabled={workersOff}
          className={`w-28 ${textInputClass} disabled:opacity-50`}
        />
      </div>
    </div>
  )
}
