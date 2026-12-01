import { Loader2, Download, Archive, AlertTriangle, RotateCw, WifiOff } from 'lucide-react'
import clsx from 'clsx'
import CompatBadge from '../common/CompatBadge'
import { CardOverlay, CardPreview, CornerBadge, GridCard, PlayButton, ProgressBar } from '../common/GridCard'
import { hasBackup, hasDamagedFiles, progressVerb, verifyProblemLabel } from '../../utils/wallpaper'
import { t, tagLabel } from '../../i18n'
import { blurOnEnter } from '../../utils/dom'
import type { CardViewProps } from './cardViewProps'

interface Props extends CardViewProps {
  lweInstalled: boolean
  compact: boolean
  tiny: boolean
}

export default function WallpaperTile({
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
  lweInstalled,
  compact,
  tiny,
  onSelect,
  onContextMenu
}: Props) {
  const { error, downloadPercentage, isRedownloading, handleRedownload, fpsInput, setFpsInput, handleFpsBlur, isApplying, handleApply } = card

  return (
    <GridCard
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
      <CardPreview src={previewSrc} alt={wallpaper.title}>
        {wallpaper.downloading && (
          <CardOverlay>
            <Download size={20} className="text-accent-400 animate-bounce" />
            <span className="text-xs text-gray-300">
              {downloadPercentage != null ? t('subscribe.downloadingPercent', { percent: downloadPercentage }) : t('subscribe.downloading')}
            </span>
            {downloadPercentage != null && (
              <ProgressBar percentage={downloadPercentage} className="h-1 w-full max-w-[140px] rounded-full bg-fg/10" />
            )}
          </CardOverlay>
        )}
        {(wallpaper.downloadFailed || hasDamagedFiles(wallpaper)) && (
          <CardOverlay>
            <AlertTriangle size={20} className={wallpaper.downloadFailed ? 'text-red-400' : 'text-amber-400'} />
            <span className="text-xs text-gray-300">
              {wallpaper.downloadFailed ? t('subscribe.downloadFailed') : verifyProblemLabel(wallpaper.verifyProblem!)}
            </span>
            <button
              onClick={(e) => void handleRedownload(e)}
              disabled={isRedownloading}
              className="flex items-center gap-1 rounded bg-accent-600/80 px-2 py-1 text-xs text-white transition-colors hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isRedownloading ? <Loader2 size={11} className="animate-spin" /> : <RotateCw size={11} />}
              {wallpaper.downloadFailed ? t('subscribe.redownload') : t('verify.repair')}
            </button>
          </CardOverlay>
        )}
        {backupProgress != null && (
          <CardOverlay>
            <Archive size={20} className="text-accent-400 animate-pulse" />
            <span className="text-xs text-gray-300">
              {backupProgress.status === 'verifying'
                ? t('backup.verifying', { percent: backupProgress.percentage })
                : t('backup.progress', { verb: progressVerb([backupProgress]), percent: backupProgress.percentage })}
            </span>
            <ProgressBar percentage={backupProgress.percentage} className="h-1 w-full max-w-[140px] rounded-full bg-fg/10" />
          </CardOverlay>
        )}
        {featureBadges && <div className="absolute right-2 top-2 flex gap-1">{featureBadges}</div>}
        {backupProgress == null && hasBackup(wallpaper) && (
          <CornerBadge className="bottom-2 right-2 bg-black/60 text-accent-300" title={t('backup.badge')}>
            <Archive size={12} />
          </CornerBadge>
        )}
        {wallpaper.unavailable && (
          <CornerBadge
            className="bottom-2 left-2 bg-amber-600/80 text-white"
            title={t('library.unavailableBadge')}
          >
            <WifiOff size={12} />
          </CornerBadge>
        )}
        <CompatBadge
          compat={wallpaper.compat}
          className={clsx('absolute bottom-2', wallpaper.unavailable ? 'left-8' : 'left-2')}
        />
      </CardPreview>

      <div className={tiny ? 'p-2' : 'p-3'}>
        <h3 className={clsx('truncate font-medium text-gray-200', tiny ? 'text-xs' : 'text-sm')} title={wallpaper.title}>
          {wallpaper.title}
        </h3>
        {!tiny && wallpaper.tags.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {wallpaper.tags.slice(0, 3).map((tag) => (
              <span key={tag} className="whitespace-nowrap rounded bg-fg/5 px-1.5 py-0.5 text-xs text-gray-400">
                {tagLabel(tag)}
              </span>
            ))}
          </div>
        )}
        <div className={clsx('mt-2 items-center gap-1.5', tiny ? 'hidden' : 'flex')} onClick={(e) => { e.stopPropagation() }}>
          <span className="text-xs text-gray-500">{t('library.fps')}</span>
          <input
            type="number"
            min={1}
            max={360}
            placeholder={t('library.fpsDefault')}
            value={fpsInput}
            onChange={(e) => { setFpsInput(e.target.value) }}
            onBlur={handleFpsBlur}
            onKeyDown={blurOnEnter}
            className="w-16 rounded bg-fg/5 px-1.5 py-0.5 text-xs text-gray-300 outline-none focus:ring-1 focus:ring-accent-500 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
          />
        </div>
        {error && <p className="mt-1 text-xs text-red-400">{error}</p>}
        <div className={clsx('flex items-center justify-start', tiny ? 'mt-1.5' : 'mt-2', tiny ? 'gap-0.5' : compact ? 'gap-1' : 'gap-2')}>
          {actionButtons}
        </div>
      </div>

      <div className="absolute right-2 top-2">
        <PlayButton
          busy={isApplying}
          ready={!playBlocked}
          disabled={isApplying || playBlocked}
          title={
            wallpaper.downloading
              ? t('play.stillDownloading')
              : wallpaper.downloadFailed
                ? t('play.downloadFailed')
                : !lweInstalled
                  ? t('play.installFirst')
                  : t('play.wallpaper')
          }
          onClick={() => void handleApply()}
        />
      </div>
    </GridCard>
  )
}
