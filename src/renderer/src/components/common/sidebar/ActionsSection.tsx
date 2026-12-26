import { useState, type ReactNode } from 'react'
import { Download, ExternalLink, Loader2, MessageCircle, Play, Trash2, User, type LucideIcon } from 'lucide-react'
import clsx from 'clsx'
import { playsInEngine, type ScreenTarget, type WallpaperMeta } from '@shared/types'
import { useBusy } from '../../../hooks/useBusy'
import { useDeleteLocal, useShowSpan } from '../../../hooks/useWallpaperActions'
import { t } from '../../../i18n'
import { openProfilePage, openWorkshopPage } from '../../../utils/steam'
import { isOwnFolder } from '@shared/ownWallpaper'
import { canUnsubscribe } from '../../../utils/wallpaper'
import ScreenSelect from '../ScreenSelect'
import SpanSection from './SpanSection'
import VoteButtons from './VoteButtons'

function SidebarButton({ icon: Icon, onClick, children }: { icon: LucideIcon; onClick: () => void; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      className="flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-fg/5 px-2 py-1.5 text-xs text-gray-300 transition-colors hover:bg-fg/10"
    >
      <Icon size={12} />
      {children}
    </button>
  )
}

// the first click only arms it
function ConfirmButton({ label, onConfirm }: { label: string; onConfirm: () => void | Promise<void> }) {
  const [confirming, setConfirming] = useState(false)
  const [working, setWorking] = useState(false)

  async function click() {
    if (!confirming) {
      setConfirming(true)
      return
    }
    setWorking(true)
    try {
      await onConfirm()
    } finally {
      setWorking(false)
      setConfirming(false)
    }
  }

  return (
    <button
      onClick={() => void click()}
      disabled={working}
      className={clsx(
        'flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs transition-colors',
        confirming ? 'bg-red-600 text-white hover:bg-red-500' : 'bg-fg/5 text-gray-300 hover:bg-red-500/20 hover:text-red-400'
      )}
    >
      {working ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
      {confirming ? t('detail.clickToConfirm') : label}
    </button>
  )
}

interface Props {
  id: string
  workshopId: boolean
  unavailable: boolean
  canPlay: boolean
  isSubscribed: boolean
  creatorSteamId: string | undefined
  meta: WallpaperMeta | null | undefined
  localPath: string | undefined
  lweInstalled: boolean
  perScreen: boolean
  targets: ScreenTarget[]
  playScreen: ScreenTarget
  onPlayScreenChange: (screen: ScreenTarget) => void
  currentSpan: ScreenTarget[] | null
  onPlay: (screen?: ScreenTarget) => void | Promise<void>
  onSubscribe: () => void
  onUnsubscribe: () => void | Promise<void>
}

export default function ActionsSection({
  id,
  workshopId,
  unavailable,
  canPlay,
  isSubscribed,
  creatorSteamId,
  meta,
  localPath,
  lweInstalled,
  perScreen,
  targets,
  playScreen,
  onPlayScreenChange,
  currentSpan,
  onPlay,
  onSubscribe,
  onUnsubscribe
}: Props) {
  const [isApplying, runApply] = useBusy()
  const showSpan = useShowSpan()
  const deleteLocal = useDeleteLocal()
  const local = !!meta && isOwnFolder(meta)
  const realScreens = targets.filter((screen) => screen !== '*')
  const spannable = playsInEngine(meta?.type)

  async function handlePlay() {
    if (!canPlay || isApplying) return
    await runApply(async () => { await onPlay(perScreen ? playScreen : undefined) })
  }

  return (
    <div className="flex flex-col gap-1.5 border-t border-fg/5 pt-2">
      <VoteButtons id={id} workshopId={workshopId} unavailable={unavailable} />

      {canPlay && perScreen && (
        <ScreenSelect targets={targets} value={playScreen} onChange={onPlayScreenChange} title={t('playlist.whichScreen')} />
      )}
      {canPlay && (
        <button
          onClick={() => void handlePlay()}
          disabled={isApplying || !lweInstalled}
          title={lweInstalled ? undefined : t('play.installFirst')}
          className="flex items-center justify-center gap-1.5 rounded-lg bg-accent-600 py-1.5 text-xs text-white transition-colors hover:bg-accent-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isApplying ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />}
          {t('play.wallpaper')}
        </button>
      )}

      {canPlay && perScreen && realScreens.length > 1 && lweInstalled && !!localPath && spannable && (
        <SpanSection key={id} screens={realScreens} current={currentSpan} onSpan={(screens) => showSpan(id, meta?.title ?? id, screens)} />
      )}

      <div className="flex flex-wrap gap-1.5">
        {workshopId && !isSubscribed && (
          <SidebarButton icon={Download} onClick={onSubscribe}>
            {t('subscribe.subscribe')}
          </SidebarButton>
        )}
        {(isSubscribed || (meta && canUnsubscribe(meta))) && (
          <ConfirmButton key={id} label={t('subscribe.unsubscribe')} onConfirm={onUnsubscribe} />
        )}
        {local && <ConfirmButton key={`delete-${id}`} label={t('localDelete.action')} onConfirm={() => deleteLocal([id])} />}

        {workshopId && (
          <>
            <SidebarButton icon={MessageCircle} onClick={() => void window.electronAPI.steam.openWorkshopItem(id)}>
              {t('detail.comment')}
            </SidebarButton>
            <SidebarButton icon={ExternalLink} onClick={() => { openWorkshopPage(id) }}>
              {t('menu.openWorkshop')}
            </SidebarButton>
          </>
        )}

        {creatorSteamId && (
          <SidebarButton icon={User} onClick={() => { openProfilePage(creatorSteamId) }}>
            {t('detail.viewProfile')}
          </SidebarButton>
        )}
      </div>
    </div>
  )
}
