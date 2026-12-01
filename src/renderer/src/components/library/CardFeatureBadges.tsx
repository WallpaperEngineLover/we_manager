import type { WallpaperMeta } from '@shared/types'
import type { CardBadges } from '@shared/cardBadges'
import { t } from '../../i18n'

interface Props {
  wallpaper: WallpaperMeta
  badges: CardBadges
}

export function hasFeatureBadges(wallpaper: WallpaperMeta, badges: CardBadges): boolean {
  return !!((badges.hdr && wallpaper.hdr) || (badges.hrtf && wallpaper.hrtf))
}

export default function CardFeatureBadges({ wallpaper, badges }: Props) {
  return (
    <>
      {badges.hdr && wallpaper.hdr && (
        <span
          className="rounded bg-black/70 px-1 py-0.5 text-[10px] font-semibold leading-none tracking-wide text-amber-300"
          title={wallpaper.type === 'video' ? t('hdr.video') : t('hdr.scene')}
        >
          HDR
        </span>
      )}
      {badges.hrtf && wallpaper.hrtf && (
        <span
          className="rounded bg-black/70 px-1 py-0.5 text-[10px] font-semibold leading-none tracking-wide text-sky-300"
          title={t('hrtf.badge')}
        >
          HRTF
        </span>
      )}
    </>
  )
}
