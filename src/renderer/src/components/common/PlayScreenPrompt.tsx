import { useState } from 'react'
import type { ScreenTarget } from '@shared/types'
import { CARD_PLAY_DEFAULT_SCREEN } from '@shared/playScreen'
import { usePromptHost } from '../../hooks/usePromptHost'
import { t } from '../../i18n'
import ScreenSelect from './ScreenSelect'
import PromptDialog from './PromptDialog'

let openPrompt: ((targets: ScreenTarget[]) => Promise<ScreenTarget | null>) | null = null

export function askPlayScreen(targets: ScreenTarget[]): Promise<ScreenTarget | null> {
  if (!openPrompt) return Promise.resolve(CARD_PLAY_DEFAULT_SCREEN)
  return openPrompt(targets)
}

export default function PlayScreenPrompt() {
  const [value, setValue] = useState<ScreenTarget>(CARD_PLAY_DEFAULT_SCREEN)
  const { pending, finish } = usePromptHost<[ScreenTarget[]], ScreenTarget, { targets: ScreenTarget[] }>(
    (opener) => { openPrompt = opener },
    (targets) => {
      setValue(CARD_PLAY_DEFAULT_SCREEN)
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
          onClick={() => { finish(value) }}
          className="rounded-lg bg-accent-600 px-3 py-1.5 text-sm text-white hover:bg-accent-500"
        >
          {t('play.wallpaper')}
        </button>
      </div>
    </PromptDialog>
  )
}
