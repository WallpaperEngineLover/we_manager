import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Monitor, MonitorSmartphone, StretchHorizontal } from 'lucide-react'
import type { DisplayMode } from '@shared/types'
import { ipcMessage } from '@shared/ipcError'
import { WARNING, useToast } from '../common/Toast'
import { invalidateDisplayMode, useConfig } from '../../hooks/queries'
import { useBusy } from '../../hooks/useBusy'
import { t } from '../../i18n'
import { toggle } from '../../utils/array'
import { screenLabel } from '../../utils/screens'
import type { MessageKey } from '@shared/i18n'
import { SectionTitle } from './SettingsCard'

const MODES: { mode: DisplayMode; label: MessageKey; icon: typeof Monitor }[] = [
  { mode: 'shared', label: 'display.shared', icon: Monitor },
  { mode: 'per-screen', label: 'display.perScreen', icon: MonitorSmartphone },
  { mode: 'span', label: 'display.span', icon: StretchHorizontal }
]

export default function DisplaySettings({ screens }: { screens: string[] }) {
  const queryClient = useQueryClient()
  const config = useConfig()
  const { showToast } = useToast()
  const [switching, runSwitch] = useBusy()
  const current = config?.displayMode ?? 'shared'
  const disabled = config?.disabledScreens ?? []
  const playScreen = config?.playScreenDefault ?? null
  const { data: mirrored = [] } = useQuery({
    queryKey: ['mirrored-screens'],
    queryFn: () => window.electronAPI.lwe.mirroredScreens()
  })
  const { data: spanSupported = true } = useQuery({
    queryKey: ['span-supported'],
    queryFn: () => window.electronAPI.lwe.spanSupported()
  })
  const usedScreens = screens.filter((s) => !disabled.includes(s) && !mirrored.includes(s))

  async function toggleScreen(screen: string) {
    const next = toggle(disabled, screen)
    await window.electronAPI.config.setDisabledScreens(next)
    for (const key of ['config', 'display-targets']) void queryClient.invalidateQueries({ queryKey: [key] })
  }

  async function askAgain() {
    await window.electronAPI.config.setPlayScreenDefault(null)
    void queryClient.invalidateQueries({ queryKey: ['config'] })
  }

  async function switchTo(mode: DisplayMode) {
    if (mode === current || switching) return
    await runSwitch(async () => {
      try {
        await window.electronAPI.config.setDisplayMode(mode)
      } catch (err) {
        showToast(ipcMessage(err), WARNING)
      }
      invalidateDisplayMode(queryClient)
    })
  }

  return (
    <div>
      <SectionTitle title={t('display.title')} hint={t('display.description')} />
      <div className="mt-3 inline-flex overflow-hidden rounded-lg text-sm">
        {MODES.map(({ mode, label, icon: Icon }) => (
          <button
            key={mode}
            onClick={() => void switchTo(mode)}
            disabled={switching}
            className={`flex items-center gap-2 px-3 py-2 transition-colors ${
              current === mode ? 'bg-accent-600 text-white' : 'bg-fg/5 text-gray-400 hover:text-gray-200'
            }`}
          >
            {switching && current !== mode ? <Loader2 size={14} className="animate-spin" /> : <Icon size={14} />}
            {t(label)}
          </button>
        ))}
      </div>
      {current === 'span' && (
        <p className="mt-2 text-xs text-gray-500">
          {t('display.spanDescription')}
          {!spanSupported && ` ${t('display.spanEngineTooOld')}`}
          {spanSupported && usedScreens.length < 2 && ` ${t('display.spanNeedsTwo')}`}
        </p>
      )}
      {screens.length > 1 && (
        <div className="mt-4">
          <p className="text-xs text-gray-500">{t('display.useScreens')}</p>
          <div className="mt-2 space-y-1">
            {screens.map((screen) => {
              const isMirror = mirrored.includes(screen)
              const on = !disabled.includes(screen) && !isMirror
              // with none left the engine would use all of them again
              const isLast = on && usedScreens.length === 1
              return (
                <label key={screen} className={`flex items-center gap-2 text-sm ${isMirror ? 'text-gray-600' : isLast ? 'text-gray-300' : 'cursor-pointer text-gray-300'}`}>
                  <input type="checkbox" checked={on} disabled={isMirror || isLast} onChange={() => void toggleScreen(screen)} />
                  {screen}
                  {isMirror && <span className="text-xs text-gray-500">{t('display.mirrored')}</span>}
                </label>
              )
            })}
          </div>
          <p className="mt-2 text-xs text-gray-600">{t('display.useScreensHint')}</p>
        </div>
      )}
      {current === 'per-screen' && (
        <p className="mt-2 text-xs text-gray-500">
          {screens.length > 0 ? t('display.detected', { screens: screens.join(', ') }) : t('display.noneDetected')}
          {screens.length > 1 &&
            ` ${t('display.restartNote')}`}
        </p>
      )}
      {current === 'per-screen' && screens.length > 1 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-gray-500">
          <span>
            {playScreen === null ? t('display.playScreenAsk') : t('display.playScreenSet', { screen: screenLabel(playScreen) })}
          </span>
          {playScreen !== null && (
            <button
              type="button"
              onClick={() => void askAgain()}
              className="rounded-lg bg-fg/5 px-2.5 py-1 text-gray-300 hover:text-gray-100"
            >
              {t('display.playScreenReset')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
