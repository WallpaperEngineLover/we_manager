import { useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  Columns3,
  Copy,
  Hash,
  ExternalLink,
  Eye,
  FolderOpen,
  Film,
  HardDrive,
  ListPlus,
  ListVideo,
  Monitor,
  MoveRight,
  StretchHorizontal,
  ShieldCheck,
  Tags,
  Trash2,
  Upload,
  User,
  Zap
} from 'lucide-react'
import type { Playlist, WallpaperMeta } from '@shared/types'
import { MenuItem, MenuSeparator, SubMenu } from './ContextMenu'
import { openOptimizeVideo } from './OptimizeVideoModal'
import { openPublish } from '../workshop/PublishModal'
import { openOwnTags } from '../library/OwnTagsModal'
import { askSpanScreens } from './SpanScreensPrompt'
import { runQuickOptimize, useQuickOptimizeRunning } from '../../hooks/useQuickOptimize'
import { useToast } from './Toast'
import { useConfig } from '../../hooks/queries'
import { useOrderedPlaylists } from '../../hooks/useOrderedPlaylists'
import { useDisplayTargets } from '../../hooks/useDisplayTargets'
import { useDeleteLocal, useShowSpan, useUnsubscribe, useVerifyFiles } from '../../hooks/useWallpaperActions'
import { copyIdList } from '../../utils/clipboard'
import { formatFileSize } from '../../utils/format'
import { isWorkshopId, openWorkshopPage } from '../../utils/steam'
import { resolveCreatorSteamId } from '../../utils/wallpaper'
import { t } from '../../i18n'
import type { menuTargets } from './wallpaperMenuTargets'
import { backupWallpapers, removeBackups, transferWallpapers } from './wallpaperMenuActions'

export type Run = (action: () => unknown) => () => void
type Targets = ReturnType<typeof menuTargets>

export function ManageItems({ targets, run }: { targets: Targets; run: Run }) {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const isBackupConfigured = useConfig()?.backupPath != null
  const unsubscribe = useUnsubscribe()
  const deleteLocal = useDeleteLocal()
  const verifyFiles = useVerifyFiles()
  const quickRunning = useQuickOptimizeRunning()
  const { backupable, backups, deletable, unsubscribable, publishable, taggable, optimizable, quickable, freedBytes } = targets
  const menuContext = { queryClient, showToast }

  function confirmDeleteLocal() {
    const question =
      deletable.length === 1
        ? t('localDelete.confirmOne', { title: deletable[0].title })
        : t('localDelete.confirmMany', { count: deletable.length })
    if (confirm(question)) return deleteLocal(deletable.map((w) => w.id))
  }

  return (
    <>
      {backupable.length > 0 && isBackupConfigured && (
        <MenuItem icon={Archive} onClick={run(() => backupWallpapers(backupable, menuContext))}>
          {t('backup.action')}
        </MenuItem>
      )}
      {backups.length > 0 && (
        <MenuItem icon={Trash2} danger onClick={run(() => removeBackups(backups, menuContext))}>
          {t('backup.delete')}
        </MenuItem>
      )}
      {publishable && (
        <MenuItem icon={Upload} onClick={run(() => { openPublish(publishable.localPath) })}>
          {t('publish.menu')}
        </MenuItem>
      )}
      {taggable.length > 0 && (
        <MenuItem icon={Tags} onClick={run(() => { openOwnTags(taggable) })}>
          {t('ownTags.action')}
        </MenuItem>
      )}
      {optimizable && !quickRunning && (
        <MenuItem icon={Film} onClick={run(() => { openOptimizeVideo(optimizable.id) })}>
          {t('optimize.action')}
        </MenuItem>
      )}
      {quickable.length > 0 && !quickRunning && (
        <MenuItem
          icon={Zap}
          onClick={run(() => runQuickOptimize(quickable.map((w) => w.id), () => { void queryClient.invalidateQueries({ queryKey: ['library'] }) }))}
        >
          {t('quick.action')}
        </MenuItem>
      )}
      {backupable.length > 0 && (
        <MenuItem icon={ShieldCheck} onClick={run(async () => { showToast(await verifyFiles(backupable.map((w) => w.id), () => {})); })}>
          {t('verify.action')}
        </MenuItem>
      )}
      {deletable.length > 0 && (
        <MenuItem icon={Trash2} danger onClick={run(confirmDeleteLocal)}>
          {t('localDelete.action')}
        </MenuItem>
      )}
      {unsubscribable.length > 0 && (
        <MenuItem danger onClick={run(() => unsubscribe(unsubscribable.map((w) => w.id)))}>
          {t('subscribe.unsubscribe')}
          {unsubscribable.length > 1 && freedBytes > 0 && (
            <span className="ml-auto pl-4 font-medium tabular-nums text-red-500">-{formatFileSize(freedBytes)}</span>
          )}
        </MenuItem>
      )}
    </>
  )
}

export function ReachItems({
  ids,
  wallpapers,
  targets,
  run,
  onBrowseCreator
}: {
  ids: string[]
  wallpapers: WallpaperMeta[]
  targets: Targets
  run: Run
  onBrowseCreator?: (creatorSteamId: string) => void
}) {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const config = useConfig()
  const showSpan = useShowSpan()
  const { targets: screens, perScreen } = useDisplayTargets()
  const { video, creatorSource, spannable, splittable } = targets
  const workshopIds = ids.filter(isWorkshopId)
  const realScreens = screens.filter((screen) => screen !== '*')

  async function addToSplit(screen: string) {
    const split = config?.splitScreens?.[screen] ?? { layout: 'aspect' as const, slots: [] }
    const slots = [...split.slots, ...splittable.map((w) => ({ wallpaperId: w.id }))]
    await window.electronAPI.wallpaper.setSplit(screen, { ...split, slots })
    void queryClient.invalidateQueries({ queryKey: ['config'] })
    showToast(t('split.added', { count: splittable.length, screen }))
  }

  async function spanOverScreens(wallpaper: WallpaperMeta) {
    const picked = await askSpanScreens(realScreens)
    if (picked) await showSpan(wallpaper.id, wallpaper.title, picked)
  }

  async function openLocally() {
    const paths = wallpapers.filter((w) => w.localPath).map((w) => w.localPath!)
    if (paths.length > 0) await window.electronAPI.shell.openPaths(paths)
  }

  async function browseCreator() {
    if (!creatorSource) return
    const creatorSteamId = await resolveCreatorSteamId(creatorSource)
    if (creatorSteamId) onBrowseCreator?.(creatorSteamId)
    else showToast(t('creator.notFound'))
  }

  return (
    <>
      {workshopIds.length > 0 && (
        <MenuItem icon={ExternalLink} onClick={run(() => { workshopIds.forEach(openWorkshopPage) })}>
          {t('menu.openWorkshop')}
        </MenuItem>
      )}
      <MenuItem icon={Hash} onClick={run(() => copyIdList(ids, showToast))}>
        {t('menu.copyIds')}
      </MenuItem>
      <MenuItem icon={FolderOpen} onClick={run(openLocally)}>
        {t('menu.openLocally')}
      </MenuItem>
      {video && (
        <MenuItem icon={Eye} onClick={run(() => window.electronAPI.shell.openWithDefault(video))}>
          {t('menu.previewMedia')}
        </MenuItem>
      )}
      {creatorSource && (
        <MenuItem icon={User} onClick={run(browseCreator)}>
          {t('menu.browseCreator')}
        </MenuItem>
      )}
      {perScreen && realScreens.length > 1 && spannable && (
        <MenuItem icon={StretchHorizontal} onClick={run(() => spanOverScreens(spannable))}>
          {t('span.menu')}
        </MenuItem>
      )}
      {perScreen && splittable.length > 0 && (
        <SubMenu icon={Columns3} label={t('split.addTo')}>
          {realScreens.map((screen) => (
            <MenuItem key={screen} icon={Monitor} onClick={run(() => addToSplit(screen))}>
              {screen}
            </MenuItem>
          ))}
        </SubMenu>
      )}
    </>
  )
}

const TRANSFERS = [
  ['copy', Copy, 'transfer.copyTo'],
  ['move', MoveRight, 'transfer.moveTo']
] as const

export function TransferItems({ targets, run }: { targets: Targets; run: Run }) {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const libraries = useConfig()?.extraLibraries ?? []
  const { transferable, moveLocked } = targets
  if (libraries.length === 0 || transferable.length === 0) return null
  const menuContext = { queryClient, showToast }

  return (
    <>
      <MenuSeparator />
      {TRANSFERS.map(([action, icon, label]) =>
        action === 'move' && moveLocked ? (
          <MenuItem key={action} icon={icon} disabled onClick={() => undefined}>
            {t('transfer.moveLocked')}
          </MenuItem>
        ) : (
          <SubMenu key={action} icon={icon} label={t(label)}>
            {libraries.map((l) => (
              <MenuItem key={l.path} icon={HardDrive} onClick={run(() => transferWallpapers(transferable, l, action, menuContext))}>
                <span title={l.path}>{l.name}</span>
              </MenuItem>
            ))}
          </SubMenu>
        )
      )}
    </>
  )
}

export function PlaylistMenuItems({ ids, run }: { ids: string[]; run: Run }) {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const { playlists } = useOrderedPlaylists()

  async function add(playlist: Playlist) {
    await window.electronAPI.playlist.addItems(playlist.id, ids)
    void queryClient.invalidateQueries({ queryKey: ['playlists'] })
    showToast(t('playlist.addedTo', { title: playlist.title }))
  }

  return (
    <SubMenu icon={ListPlus} label={t('playlist.addSelection')} empty={t('playlist.noPlaylists')}>
      {playlists.map((playlist) => (
        <MenuItem key={playlist.id} icon={ListVideo} onClick={run(() => add(playlist))}>
          {playlist.title}
        </MenuItem>
      ))}
    </SubMenu>
  )
}
