import { Loader2, Download, Archive, RotateCw, WifiOff } from 'lucide-react'
import CompatBadge from '../common/CompatBadge'
import { CardPreview, GridCard, PlayButton } from '../common/GridCard'
import { hasBackup, hasDamagedFiles, verifyProblemLabel } from '../../utils/wallpaper'
import { t, tagLabel } from '../../i18n'
import type { CardViewProps } from './cardViewProps'

export default function WallpaperListRow({
  wallpaper,
  selected,
  isDetailOpen,
  steam,
  borders,
  card,
  previewSrc,
  backupProgress,
  featureBadges,
  actionButtons,
  playBlocked,
  onSelect,
  onContextMenu
}: CardViewProps) {
  const { error, downloadPercentage, isRedownloading, handleRedownload, isApplying, handleApply } = card

  const issue = wallpaper.downloadFailed || hasDamagedFiles(wallpaper)
  return (
    <GridCard
      row
      data-wallpaper-id={wallpaper.id}
      selected={selected}
      isDetailOpen={isDetailOpen}
      steam={steam}
      borders={borders}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('text/wallpaper-id', wallpaper.id)
        e.dataTransfer.setData('text/wallpaper-selected', 'true')
        e.dataTransfer.effectAllowed = 'copy'
      }}
      onClick={onSelect}
      onContextMenu={onContextMenu}
    >
      <div className="w-20 shrink-0">
        <CardPreview src={previewSrc} alt={wallpaper.title} dimmed={wallpaper.downloading || issue} />
      </div>
      <div className="min-w-0 flex-1 px-3 py-1">
        <h3 className="truncate text-sm font-medium text-gray-200" title={wallpaper.title}>
          {wallpaper.title}
        </h3>
        <div className="flex items-center gap-1 overflow-hidden">
          {wallpaper.tags.slice(0, 3).map((tag) => (
            <span key={tag} className="whitespace-nowrap rounded bg-fg/5 px-1.5 text-[11px] text-gray-400">
              {tagLabel(tag)}
            </span>
          ))}
          {error && <span className="truncate text-[11px] text-red-400">{error}</span>}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5 pr-3" onClick={(e) => { e.stopPropagation() }}>
        {wallpaper.downloading && (
          <span className="flex items-center gap-1 text-xs text-gray-300">
            <Download size={12} className="animate-bounce text-accent-400" />
            {downloadPercentage != null ? `${downloadPercentage}%` : t('subscribe.downloading')}
          </span>
        )}
        {backupProgress != null && (
          <span className="flex items-center gap-1 text-xs text-gray-300">
            <Archive size={12} className="animate-pulse text-accent-400" />
            {backupProgress.percentage}%
          </span>
        )}
        {issue && (
          <button
            onClick={(e) => void handleRedownload(e)}
            disabled={isRedownloading}
            title={wallpaper.downloadFailed ? t('subscribe.downloadFailed') : verifyProblemLabel(wallpaper.verifyProblem!)}
            className="flex items-center gap-1 rounded bg-accent-600/80 px-2 py-1 text-xs text-white transition-colors hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isRedownloading ? <Loader2 size={11} className="animate-spin" /> : <RotateCw size={11} />}
            {wallpaper.downloadFailed ? t('subscribe.redownload') : t('verify.repair')}
          </button>
        )}
        {featureBadges}
        {backupProgress == null && hasBackup(wallpaper) && <Archive size={12} className="text-accent-300" />}
        {wallpaper.unavailable && <WifiOff size={12} className="text-amber-400" />}
        <CompatBadge compat={wallpaper.compat} />
        {actionButtons}
        <PlayButton
          busy={isApplying}
          ready={!playBlocked}
          disabled={isApplying || playBlocked}
          title={t('play.wallpaper')}
          onClick={() => void handleApply()}
        />
      </div>
    </GridCard>
  )
}
