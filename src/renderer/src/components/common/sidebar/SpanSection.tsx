import { useState } from 'react'
import { Loader2, StretchHorizontal } from 'lucide-react'
import type { ScreenTarget } from '@shared/types'
import { useBusy } from '../../../hooks/useBusy'
import { t } from '../../../i18n'
import { toggle as toggled } from '../../../utils/array'
import SidebarSection from './SidebarSection'

interface Props {
  screens: ScreenTarget[]
  current: ScreenTarget[] | null
  onSpan: (screens: ScreenTarget[]) => Promise<boolean>
}

export default function SpanSection({ screens, current, onSpan }: Props) {
  const [checked, setChecked] = useState<ScreenTarget[] | null>(null)
  const [busy, runBusy] = useBusy()
  const picked = checked ?? current ?? []
  const enough = picked.length >= 2

  function toggle(screen: ScreenTarget) {
    setChecked(toggled(picked, screen))
  }

  function span() {
    return runBusy(async () => {
      if (await onSpan(screens.filter((screen) => picked.includes(screen)))) setChecked(null)
    })
  }

  return (
    <SidebarSection icon={StretchHorizontal} title={t('span.section')} defaultOpen={!!current}>
      <div className="mt-2 space-y-2">
        <p className="text-xs text-gray-500">{t('span.hint')}</p>
        <div className="space-y-1">
          {screens.map((screen) => (
            <label key={screen} className="flex cursor-pointer items-center gap-2 text-xs text-gray-300">
              <input type="checkbox" checked={picked.includes(screen)} disabled={busy} onChange={() => { toggle(screen) }} />
              {screen}
            </label>
          ))}
        </div>
        {current && <p className="text-xs text-gray-500">{t('span.current', { screens: current.join(', ') })}</p>}
        {!enough && <p className="text-xs text-gray-500">{t('span.needsTwo')}</p>}
        <button
          onClick={() => void span()}
          disabled={!enough || busy}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-accent-600 py-1.5 text-xs text-white transition-colors hover:bg-accent-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? <Loader2 size={12} className="animate-spin" /> : <StretchHorizontal size={12} />}
          {t('span.apply')}
        </button>
      </div>
    </SidebarSection>
  )
}
