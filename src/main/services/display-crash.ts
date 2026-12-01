import { IpcChannels } from '@shared/ipc-channels'
import type { CrashEvent, ScreenTarget, WallpaperMeta } from '@shared/types'
import { getAllWallpapers, getWallpaper } from './library.service'
import { applyWallpaperMeta } from './wallpaper.service'
import { ALL_SCREENS } from './lwe-args'
import type { LweExitInfo } from './lwe-instances'
import { clearAssignment } from './wallpaper-state.service'
import { t } from '../i18n'
import { RELAUNCH_COOLDOWN_MS, hooks, lastAutoRelaunch, launchChecks, notifyCrash, patchCompat, send, watchLaunch } from './display-state'

type SplitRelauncher = (screen: ScreenTarget) => Promise<unknown>

function wallpaperForPath(wallpaperPath: string): WallpaperMeta | undefined {
  if (!wallpaperPath) return undefined
  return getAllWallpapers().find((w) => w.localPath === wallpaperPath)
}

async function relaunchFresh(wallpaper: WallpaperMeta, screen: ScreenTarget, span: string[] | null): Promise<boolean> {
  try {
    await applyWallpaperMeta(getWallpaper(wallpaper.id) ?? wallpaper, {
      screen,
      span: span ?? undefined,
      forceFresh: true,
      dependencyPrompt: 'once',
      volume: hooks.volumeSource?.(screen, wallpaper.id)
    })
    return true
  } catch (err) {
    console.error('[Display] Fresh relaunch failed:', (err as Error).message)
    return false
  }
}

// any slot can be the one that crashed, so nothing is recorded on a wallpaper
async function handleSplitCrash(info: LweExitInfo, showSplitScreen: SplitRelauncher): Promise<void> {
  console.warn(`[Display] Split screen crashed on ${info.screen} (${info.phase}, ${info.description})`)
  const notify = (outcome: string): void => {
    const event: CrashEvent = { wallpaperId: '', title: t('split.title'), screen: info.screen, phase: info.phase, outcome }
    send(IpcChannels.EVENT_WALLPAPER_CRASHED, event)
  }
  const last = lastAutoRelaunch.get(info.screen) ?? 0
  if (info.phase !== 'launch' && Date.now() - last > RELAUNCH_COOLDOWN_MS) {
    lastAutoRelaunch.set(info.screen, Date.now())
    try {
      await showSplitScreen(info.screen)
      notify(t('crash.runtimeRestarted'))
      return
    } catch (err) {
      console.error('[Display] Split screen relaunch failed:', (err as Error).message)
    }
  }
  clearAssignment(info.screen)
  notify(info.phase === 'launch' ? t('compat.crashes') : t('compat.unstable'))
  send(IpcChannels.EVENT_DISPLAY_CHANGED)
}

export async function handleExit(info: LweExitInfo, showSplitScreen: SplitRelauncher): Promise<void> {
  if (info.crashed && info.split) return handleSplitCrash(info, showSplitScreen)
  const wallpaper = wallpaperForPath(info.wallpaperPath)
  if (!info.crashed || !wallpaper) {
    if (!info.crashed) clearAssignment(info.screen === ALL_SCREENS ? undefined : info.screen)
    send(IpcChannels.EVENT_DISPLAY_CHANGED)
    return
  }

  console.warn(`[Display] ${wallpaper.title} crashed on ${info.screen} (${info.phase}, ${info.description})`)
  const crash = { at: Date.now(), phase: info.phase, screen: info.screen, log: info.log.slice(-30) }
  clearTimeout(launchChecks.get(info.screen))
  launchChecks.delete(info.screen)

  if (info.phase === 'hotswap') {
    patchCompat(wallpaper, { hotswapCrash: true, lastCrash: crash })
    // a fresh launch tells whether only the hotswap is the problem

    if (!(await relaunchFresh(wallpaper, info.screen, info.span))) return
    notifyCrash(wallpaper, info.screen, 'hotswap', t('crash.hotswapTesting'))
    watchLaunch(wallpaper.id, info.screen, () => { notifyCrash(wallpaper, info.screen, 'hotswap', t('crash.hotswapFreshWorks')) }
    )
    return
  }

  if (info.phase === 'launch') {
    patchCompat(wallpaper, { freshLaunch: 'crash', lastCrash: crash })
    clearAssignment(info.screen === ALL_SCREENS ? undefined : info.screen)
    const skipped = hooks.playlistRecovery?.(info.screen, wallpaper.id) ?? false
    notifyCrash(wallpaper, info.screen, 'launch', skipped ? t('crash.launchSkipped') : t('compat.crashes'))
    send(IpcChannels.EVENT_DISPLAY_CHANGED)
    return
  }

  patchCompat(wallpaper, { runtimeCrashes: (wallpaper.compat?.runtimeCrashes ?? 0) + 1, lastCrash: crash })
  if (hooks.playlistRecovery?.(info.screen, wallpaper.id)) {
    notifyCrash(wallpaper, info.screen, 'runtime', t('crash.runtimeSkipped'))
    return
  }
  const last = lastAutoRelaunch.get(info.screen) ?? 0
  if (Date.now() - last > RELAUNCH_COOLDOWN_MS) {
    lastAutoRelaunch.set(info.screen, Date.now())
    if (await relaunchFresh(wallpaper, info.screen, info.span)) {
      notifyCrash(wallpaper, info.screen, 'runtime', t('crash.runtimeRestarted'))
      return
    }
  }
  clearAssignment(info.screen === ALL_SCREENS ? undefined : info.screen)
  notifyCrash(wallpaper, info.screen, 'runtime', t('compat.unstable'))
  send(IpcChannels.EVENT_DISPLAY_CHANGED)
}
