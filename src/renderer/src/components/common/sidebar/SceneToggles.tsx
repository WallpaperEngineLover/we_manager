import { EyeOff, Expand, Loader2, Move3d, ScanEye, ToggleLeft, ToggleRight, Wrench, type LucideIcon } from 'lucide-react'
import type { WallpaperMeta } from '@shared/types'
import { t } from '../../../i18n'
import { LiveBadge } from './SidebarSection'
import type { SceneSectionProps } from './sidebarPersist'
import { useBusy } from '../../../hooks/useBusy'

interface ToggleRowProps {
  icon: LucideIcon
  label: string
  title: string
  on: boolean
  busy: boolean
  live: boolean
  onClick: () => void
  first?: boolean
}

function ToggleRow({ icon: Icon, label, title, on, busy, live, onClick, first }: ToggleRowProps) {
  return (
    <button
      onClick={onClick}
      disabled={busy}
      title={title}
      className={`${first ? '' : 'mt-1 '}flex w-full items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 hover:text-gray-300 disabled:opacity-40`}
    >
      <Icon size={12} />
      <span className="flex-1 text-left">{label}</span>
      {live && <LiveBadge label={t('image.live')} />}
      {busy ? (
        <Loader2 size={14} className="animate-spin text-gray-500" />
      ) : on ? (
        <ToggleRight size={14} className="text-accent-400" />
      ) : (
        <ToggleLeft size={14} className="text-gray-600" />
      )}
    </button>
  )
}

export default function SceneToggles({ meta, localPath, lweInstalled, live, persist }: SceneSectionProps) {
  const [xrayBusy, runXray] = useBusy()
  const [parallaxBusy, runParallax] = useBusy()
  const [canvasBusy, runCanvas] = useBusy()
  const [repairBusy, runRepair] = useBusy()
  const xrayDisabled = meta?.xrayDisabled ?? false
  const xrayFullReveal = !xrayDisabled && (meta?.xrayFullReveal ?? false)

  // a toggle ignores clicks while its own save is running
  const save = (busy: boolean, run: (work: () => Promise<void>) => Promise<void>, patch: Partial<WallpaperMeta>) => {
    if (!busy) void run(() => persist(patch))
  }

  if (!(localPath && lweInstalled && meta?.type === 'scene')) return null

  return (
    <div className="border-t border-fg/5 pt-2">
      <ToggleRow
        first
        icon={ScanEye}
        label={t('detail.fullXray')}
        title={t('detail.fullXrayHint')}
        on={xrayFullReveal}
        busy={xrayBusy}
        live={live}
        onClick={() => { save(xrayBusy, runXray, { xrayFullReveal: !xrayFullReveal, xrayDisabled: false }) }}
      />
      <ToggleRow
        icon={EyeOff}
        label={t('detail.disableXray')}
        title={t('detail.disableXrayHint')}
        on={xrayDisabled}
        busy={xrayBusy}
        live={live}
        onClick={() => { save(xrayBusy, runXray, { xrayDisabled: !xrayDisabled, xrayFullReveal: false }) }}
      />
      <ToggleRow
        icon={Move3d}
        label={t('detail.disableParallax')}
        title={t('detail.disableParallaxHint')}
        on={meta.disableParallax ?? false}
        busy={parallaxBusy}
        live={live}
        onClick={() => { save(parallaxBusy, runParallax, { disableParallax: !meta.disableParallax }) }}
      />
      <ToggleRow
        icon={Expand}
        label={t('detail.showFullImage')}
        title={t('detail.showFullImageHint')}
        on={meta.expandCanvas ?? false}
        busy={canvasBusy}
        live={live}
        onClick={() => { save(canvasBusy, runCanvas, { expandCanvas: !meta.expandCanvas }) }}
      />
      <ToggleRow
        icon={Wrench}
        label={t('detail.repairAssets')}
        title={`${t('detail.repairAssetsTitle')}. ${t('detail.repairAssetsHint')}`}
        on={meta.repairAssets ?? false}
        busy={repairBusy}
        live={live}
        onClick={() => { save(repairBusy, runRepair, { repairAssets: !meta.repairAssets }) }}
      />
    </div>
  )
}
