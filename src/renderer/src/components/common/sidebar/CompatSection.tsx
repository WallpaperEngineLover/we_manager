import { useState } from 'react'
import { Bug, FlaskConical, Loader2, Undo2 } from 'lucide-react'
import type { WallpaperCompat, WallpaperMeta } from '@shared/types'
import { COMPAT_LABELS, compatStatus } from '@shared/compat'
import { ipcMessage } from '@shared/ipcError'
import { CompatStatusIcon } from '../CompatBadge'
import { WARNING, useToast } from '../Toast'
import { useBusy } from '../../../hooks/useBusy'
import { screenLabel } from '../../../utils/screens'
import { t, currentLanguage } from '../../../i18n'
import SidebarSection from './SidebarSection'
import type { MessageKey } from '@shared/i18n'

interface Props {
  wallpaper: WallpaperMeta
  canTest: boolean
  onChange: (compat: WallpaperCompat | undefined) => Promise<void>
  onTest: () => Promise<unknown>
}

const LAST_CRASH: Record<'launch' | 'hotswap' | 'runtime', MessageKey> = {
  launch: 'compat.lastCrashLaunch',
  hotswap: 'compat.lastCrashHotswap',
  runtime: 'compat.lastCrashRuntime'
}

export default function CompatSection({ wallpaper, canTest, onChange, onTest }: Props) {
  const compat = wallpaper.compat
  const status = compatStatus(compat)
  const [noteDraft, setNoteDraft] = useState<string | null>(null)
  const [showLog, setShowLog] = useState(false)
  const [testing, runTest] = useBusy()
  const { showToast } = useToast()
  const note = noteDraft ?? compat?.note ?? ''

  async function commitNote(value: string) {
    setNoteDraft(null)
    if (value.trim() === (compat?.note ?? '')) return
    const next = { ...compat, note: value.trim() || undefined }
    await onChange(Object.values(next).some((v) => v !== undefined) ? next : undefined)
  }

  async function clearStatus() {
    await onChange(compat?.note ? { note: compat.note } : undefined)
  }

  async function test() {
    try {
      await onTest()
      showToast(t('compat.testStarted'))
    } catch (err) {
      showToast(ipcMessage(err), WARNING)
    }
  }

  return (
    <SidebarSection icon={Bug} title={t('compat.title')} defaultOpen={status !== 'ok'} badge={<CompatStatusIcon status={status} />}>
      <div className="mt-2 flex flex-col gap-2 text-xs">
        <p className="flex items-center gap-1.5 text-gray-300">
          <CompatStatusIcon status={status} />
          {t(COMPAT_LABELS[status])}
        </p>

        {compat?.lastCrash && (
          <div className="text-gray-500">
            {t(LAST_CRASH[compat.lastCrash.phase])}
            {compat.lastCrash.screen !== '*' && ` ${t('status.onScreen', { screen: screenLabel(compat.lastCrash.screen) })}`},{' '}
            {new Date(compat.lastCrash.at).toLocaleString(currentLanguage())}
            {compat.runtimeCrashes ? ` ${t('compat.runtimeCount', { count: compat.runtimeCrashes })}` : ''}
            {compat.lastCrash.log.length > 0 && (
              <button onClick={() => { setShowLog((v) => !v) }} className="ml-1 text-accent-300 hover:text-accent-200">
                {showLog ? t('compat.hideLog') : t('compat.showLog')}
              </button>
            )}
            {showLog && (
              <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded bg-black/40 p-2 text-[10px] text-gray-400">
                {compat.lastCrash.log.join('\n')}
              </pre>
            )}
          </div>
        )}

        <textarea
          value={note}
          onChange={(e) => { setNoteDraft(e.target.value) }}
          onBlur={(e) => void commitNote(e.target.value)}
          rows={2}
          placeholder={t('compat.notePlaceholder')}
          className="w-full resize-y rounded border border-fg/10 bg-black/30 px-2 py-1 text-xs text-gray-200 placeholder:text-gray-600 focus:border-accent-500/50 focus:outline-none"
        />

        <div className="flex gap-1.5">
          {canTest && (
            <button
              onClick={() => void runTest(test)}
              disabled={testing}
              title={t('compat.testHint')}
              className="flex items-center gap-1 rounded bg-fg/5 px-2 py-1 text-gray-300 hover:bg-fg/10 disabled:opacity-50"
            >
              {testing ? <Loader2 size={11} className="animate-spin" /> : <FlaskConical size={11} />}
              {t('compat.test')}
            </button>
          )}
          {status !== 'ok' && (
            <button
              onClick={() => void clearStatus()}
              className="flex items-center gap-1 rounded bg-fg/5 px-2 py-1 text-gray-300 hover:bg-fg/10"
            >
              <Undo2 size={11} />
              {t('compat.forget')}
            </button>
          )}
        </div>
      </div>
    </SidebarSection>
  )
}
