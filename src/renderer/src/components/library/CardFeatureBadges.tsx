import type { WallpaperMeta } from '@shared/types'
import type { CardBadgeKind, CardBadges } from '@shared/cardBadges'
import { t } from '../../i18n'

interface Props {
  wallpaper: WallpaperMeta
  badges: CardBadges
}

export function hasFeatureBadges(wallpaper: WallpaperMeta, badges: CardBadges): boolean {
  return !!((badges.hdr && wallpaper.hdr) || (badges.hrtf && wallpaper.hrtf))
}

const FEATURES: Record<CardBadgeKind, { label: string; color: string }> = {
  hdr: { label: 'HDR', color: 'text-amber-300' },
  hrtf: { label: 'HRTF', color: 'text-sky-300' }
}

export function FeatureBadge({ kind, title }: { kind: CardBadgeKind; title?: string }) {
  const { label, color } = FEATURES[kind]
  return (
    <span className={`rounded bg-black/70 px-1 py-0.5 text-[10px] font-semibold leading-none tracking-wide ${color}`} title={title}>
      {label}
    </span>
  )
}

export default function CardFeatureBadges({ wallpaper, badges }: Props) {
  return (
    <>
      {badges.hdr && wallpaper.hdr && <FeatureBadge kind="hdr" title={wallpaper.type === 'video' ? t('hdr.video') : t('hdr.scene')} />}
      {badges.hrtf && wallpaper.hrtf && <FeatureBadge kind="hrtf" title={t('hrtf.badge')} />}
    </>
  )
}
