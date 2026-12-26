import { useState } from 'react'
import type { ScreenTarget } from '@shared/types'
import { CARD_PLAY_DEFAULT_SCREEN } from '@shared/playScreen'
import { usePromptHost } from '../../hooks/usePromptHost'
import { t } from '../../i18n'
import ScreenSelect from './ScreenSelect'
import PromptDialog, { PromptButton } from './PromptDialog'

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
    <PromptDialog title={t('playlist.whichScreen')} onCancel={() => { finish(null) }}>
      <div className="mt-3">
        <ScreenSelect targets={pending.targets} value={value} onChange={setValue} title={t('playlist.whichScreen')} />
      </div>
      <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs text-gray-400">
        <input type="checkbox" checked={always} onChange={(e) => { setAlways(e.target.checked) }} />
        {t('playScreen.always')}
      </label>
      <div className="mt-4 flex justify-end gap-2">
        <PromptButton
          onClick={() => { finish(null) }}
        >
          {t('common.cancel')}
        </PromptButton>
        <PromptButton
          primary
          autoFocus
          onClick={() => { finish({ screen: value, always }) }}
        >
          {t('play.wallpaper')}
        </PromptButton>
      </div>
    </PromptDialog>
  )
}
