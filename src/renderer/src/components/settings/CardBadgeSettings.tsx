import { useQueryClient } from '@tanstack/react-query'
import { CARD_BADGE_KINDS, type CardBadgeKind, type CardBadges } from '@shared/cardBadges'
import Toggle from '../common/Toggle'
import { FeatureBadge } from '../library/CardFeatureBadges'
import SettingsCard from './SettingsCard'
import { saveConfig } from '../../hooks/queries'
import { useCardBadges } from '../../hooks/useCardBorders'
import { t } from '../../i18n'
import type { MessageKey } from '@shared/i18n'

const HINTS: Record<CardBadgeKind, MessageKey> = { hdr: 'badges.hdrHint', hrtf: 'badges.hrtfHint' }

export default function CardBadgeSettings() {
  const queryClient = useQueryClient()
  const badges = useCardBadges()

  async function change(kind: CardBadgeKind) {
    const next: CardBadges = { ...badges, [kind]: !badges[kind] }
    await saveConfig(queryClient, { cardBadges: next }, () => window.electronAPI.config.setCardBadges(next))
  }

  return (
    <SettingsCard title={t('badges.title')} hint={t('badges.description')}>
      {CARD_BADGE_KINDS.map((kind) => (
        <div key={kind} className="flex items-start gap-3">
          <Toggle on={badges[kind]} onClick={() => void change(kind)} />
          <div className="min-w-0 flex-1">
            <FeatureBadge kind={kind} />
            <p className="mt-1 text-xs text-gray-600">{t(HINTS[kind])}</p>
          </div>
        </div>
      ))}
    </SettingsCard>
  )
}
