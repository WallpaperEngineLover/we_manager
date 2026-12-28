import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Heart, RotateCcw, ThumbsDown, ThumbsUp, type LucideIcon } from 'lucide-react'
import { CARD_BORDER_KINDS, DEFAULT_CARD_BORDERS, type CardBorderKind, type CardBorders } from '@shared/cardBorders'
import Toggle from '../common/Toggle'
import SettingsCard from './SettingsCard'
import { patchConfig, saveConfig } from '../../hooks/queries'
import { useCardBorders } from '../../hooks/useCardBorders'
import { t } from '../../i18n'
import type { MessageKey } from '@shared/i18n'

const ROWS: Record<CardBorderKind, { label: MessageKey; hint: MessageKey; icon: LucideIcon }> = {
  liked: { label: 'borders.liked', hint: 'borders.likedHint', icon: ThumbsUp },
  disliked: { label: 'borders.disliked', hint: 'borders.dislikedHint', icon: ThumbsDown },
  favorite: { label: 'borders.favorite', hint: 'borders.favoriteHint', icon: Heart },
  failed: { label: 'borders.failed', hint: 'borders.failedHint', icon: AlertTriangle }
}

const SAVE_DELAY_MS = 250

export default function CardBorderSettings() {
  const queryClient = useQueryClient()
  const saved = useCardBorders()
  const [draft, setDraft] = useState<CardBorders | null>(null)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const unsaved = useRef<CardBorders | null>(null)
  const borders = draft ?? saved

  useEffect(() => () => {
    if (saveTimer.current) clearTimeout(saveTimer.current)
    if (unsaved.current) void window.electronAPI.config.setCardBorders(unsaved.current).catch(console.error)
  }, [])

  function change(kind: CardBorderKind, patch: Partial<CardBorders[CardBorderKind]>) {
    const next = { ...borders, [kind]: { ...borders[kind], ...patch } }
    setDraft(next)
    patchConfig(queryClient, { cardBorders: next })
    if (saveTimer.current) clearTimeout(saveTimer.current)
    unsaved.current = next
    saveTimer.current = setTimeout(() => {
      unsaved.current = null
      void saveConfig(queryClient, { cardBorders: next }, () => window.electronAPI.config.setCardBorders(next)).then(() => {
        // a newer change is still waiting
        if (!unsaved.current) setDraft(null)
      }).catch(console.error)
    }, SAVE_DELAY_MS)
  }

  return (
    <SettingsCard title={t('borders.title')} hint={t('borders.description')}>
      {CARD_BORDER_KINDS.map((kind) => {
        const { icon: Icon } = ROWS[kind]
        const label = t(ROWS[kind].label)
        const border = borders[kind]
        const isDefaultColor = border.color === DEFAULT_CARD_BORDERS[kind].color
        return (
          <div key={kind} className="flex items-start gap-3">
            <Toggle on={border.enabled} onClick={() => { change(kind, { enabled: !border.enabled }); }} />
            <div className="min-w-0 flex-1">
              <span className="flex items-center gap-2 text-sm text-gray-300">
                <Icon size={14} />
                {label}
              </span>
              <p className="mt-0.5 text-xs text-gray-600">{t(ROWS[kind].hint)}</p>
            </div>
            <div className="flex items-center gap-1.5">
              {!isDefaultColor && (
                <button
                  onClick={() => { change(kind, { color: DEFAULT_CARD_BORDERS[kind].color }); }}
                  title={t('borders.resetColor')}
                  className="rounded p-1 text-gray-500 hover:bg-fg/10 hover:text-gray-300"
                >
                  <RotateCcw size={12} />
                </button>
              )}
              <label
                title={t('borders.color', { kind: label })}
                className="relative h-6 w-10 cursor-pointer overflow-hidden rounded-md ring-1 ring-fg/15"
                style={{ background: border.color, opacity: border.enabled ? 1 : 0.4 }}
              >
                <input
                  type="color"
                  value={border.color}
                  onChange={(e) => { change(kind, { color: e.target.value }); }}
                  className="absolute inset-0 cursor-pointer opacity-0"
                  aria-label={t('borders.color', { kind: label })}
                />
              </label>
            </div>
          </div>
        )
      })}
    </SettingsCard>
  )
}
