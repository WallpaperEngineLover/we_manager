import { useState } from 'react'
import type { ScreenTarget } from '@shared/types'
import { usePromptHost } from '../../hooks/usePromptHost'
import { t } from '../../i18n'
import { screenLabel } from '../../utils/screens'
import { toggle as toggled } from '../../utils/array'
import PromptDialog from './PromptDialog'

let openPrompt: ((targets: ScreenTarget[], checked: ScreenTarget[]) => Promise<ScreenTarget[] | null>) | null = null

export function askSpanScreens(targets: ScreenTarget[], checked: ScreenTarget[] = targets): Promise<ScreenTarget[] | null> {
  if (!openPrompt) return Promise.resolve(null)
  return openPrompt(targets, checked)
}

export default function SpanScreensPrompt() {
  const [checked, setChecked] = useState<ScreenTarget[]>([])
  const { pending, finish } = usePromptHost<[ScreenTarget[], ScreenTarget[]], ScreenTarget[], { targets: ScreenTarget[] }>(
    (opener) => { openPrompt = opener },
    (targets, initial) => {
      setChecked(initial.filter((screen) => targets.includes(screen)))
      return { targets }
    }
  )

  function toggle(screen: ScreenTarget) {
    setChecked((now) => toggled(now, screen))
  }

  if (!pending) return null

  const enough = checked.length >= 2

  return (
    <PromptDialog titleId="span-screens-title" onCancel={() => { finish(null) }}>
      <h3 id="span-screens-title" className="text-sm font-semibold text-gray-100">{t('span.title')}</h3>
      <p className="mt-1 text-xs text-gray-500">{t('span.hint')}</p>
      <div className="mt-3 space-y-1">
        {pending.targets.map((screen) => (
          <label key={screen} className="flex cursor-pointer items-center gap-2 text-sm text-gray-300">
            <input type="checkbox" checked={checked.includes(screen)} onChange={() => { toggle(screen) }} />
            {screenLabel(screen)}
          </label>
        ))}
      </div>
      {!enough && <p className="mt-2 text-xs text-gray-500">{t('span.needsTwo')}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button
          type="button"
          onClick={() => { finish(null) }}
          className="rounded-lg px-3 py-1.5 text-sm text-gray-300 hover:bg-fg/5"
        >
          {t('common.cancel')}
        </button>
        <button
          type="button"
          autoFocus
          disabled={!enough}
          onClick={() => { finish(pending.targets.filter((screen) => checked.includes(screen))) }}
          className="rounded-lg bg-accent-600 px-3 py-1.5 text-sm text-white hover:bg-accent-500 disabled:opacity-40"
        >
          {t('span.apply')}
        </button>
      </div>
    </PromptDialog>
  )
}
