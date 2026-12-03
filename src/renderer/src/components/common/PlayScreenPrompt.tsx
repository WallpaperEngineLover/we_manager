import { useState } from 'react'
import type { ScreenTarget } from '@shared/types'
import { CARD_PLAY_DEFAULT_SCREEN } from '@shared/playScreen'
import { usePromptHost } from '../../hooks/usePromptHost'
import { t } from '../../i18n'
import ScreenSelect from './ScreenSelect'
import PromptDialog from './PromptDialog'

export interface PlayScreenAnswer {
  screen: ScreenTarget
  always: boolean
}

let openPrompt: ((targets: ScreenTarget[]) => Promise<PlayScreenAnswer | null>) | null = null

export function askPlayScreen(targets: ScreenTarget[]): Promise<PlayScreenAnswer | null> {
  if (!openPrompt) return Promise.resolve({ screen: CARD_PLAY_DEFAULT_SCREEN, always: false })
  return openPrompt(targets)
}

export default function PlayScreenPrompt() {
  const [value, setValue] = useState<ScreenTarget>(CARD_PLAY_DEFAULT_SCREEN)
  const [always, setAlways] = useState(false)
  const { pending, finish } = usePromptHost<[ScreenTarget[]], PlayScreenAnswer, { targets: ScreenTarget[] }>(
    (opener) => { openPrompt = opener },
    (targets) => {
      setValue(CARD_PLAY_DEFAULT_SCREEN)
      setAlways(false)
      return { targets }
    }
  )

  if (!pending) return null

  return (
    <PromptDialog titleId="play-screen-title" onCancel={() => { finish(null) }}>
      <h3 id="play-screen-title" className="text-sm font-semibold text-gray-100">{t('playlist.whichScreen')}</h3>
      <div className="mt-3">
        <ScreenSelect targets={pending.targets} value={value} onChange={setValue} title={t('playlist.whichScreen')} />
      </div>
      <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs text-gray-400">
        <input type="checkbox" checked={always} onChange={(e) => { setAlways(e.target.checked) }} />
        {t('playScreen.always')}
      </label>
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
          onClick={() => { finish({ screen: value, always }) }}
          className="rounded-lg bg-accent-600 px-3 py-1.5 text-sm text-white hover:bg-accent-500"
        >
          {t('play.wallpaper')}
        </button>
      </div>
    </PromptDialog>
  )
}
