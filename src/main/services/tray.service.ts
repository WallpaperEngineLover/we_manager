import { app, dialog, Tray, Menu, nativeImage } from 'electron'
import { getPlaybackState, onPlaybackStateChanged } from './playlist-player.service'
import { userCommand } from './playback-control'
import { getAllPlaylists, onPlaylistsChanged } from './playlist.service'
import { findEditorBinary, launchEditor } from './editor.service'
import { t } from '../i18n'
import { getMainWindow } from '../utils/notifyWindow'
import appIcon from '../../../resources/icon.png?asset'

let tray: Tray | null = null
let unsubscribe: (() => void)[] = []

// a minimized window counts as visible on Linux
function isWindowShown(): boolean {
  const win = getMainWindow()
  return !!win && win.isVisible() && !win.isMinimized()
}

function toggleWindow(): void {
  const win = getMainWindow()
  if (!win) return
  if (isWindowShown()) {
    win.hide()
    return
  }
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function buildMenu(): Menu {
  const state = getPlaybackState()
  const playlists = getAllPlaylists()
  const activePlaylist = playlists.find((p) => p.id === state.playlistId)

  return Menu.buildFromTemplate([
    {
      label: isWindowShown() ? t('tray.hide') : t('tray.show'),
      click: toggleWindow
    },
    { type: 'separator' },
    {
      label: activePlaylist ? t('tray.playing', { title: activePlaylist.title.replace(/&/g, '&&') }) : t('tray.noPlaylist'),
      enabled: false
    },
    {
      label: state.isPlaying ? t('common.pause') : t('common.resume'),
      enabled: state.playlistId !== null,
      click: () => {
        void userCommand(state.isPlaying ? 'pause' : 'resume').then(refreshTray)
      }
    },
    {
      label: t('tray.next'),
      enabled: state.playlistId !== null,
      click: () => {
        void userCommand('next').then(refreshTray)
      }
    },
    { type: 'separator' },
    ...(findEditorBinary()
      ? [
          {
            label: t('settings.editorOpen'),
            click: () => {
              void launchEditor().then((result) => {
                if (result.ok) return
                console.error('[Tray] The wallpaper editor did not start:', result.message)
                void dialog.showMessageBox({ type: 'error', title: 'WE Manager', message: t('settings.editorFailed', { error: result.message ?? '' }) })
              })
            }
          },
          { type: 'separator' as const }
        ]
      : []),
    {
      label: t('tray.quit'),
      click: () => { app.quit() }
    }
  ])
}

export function refreshTray(): void {
  if (tray) tray.setContextMenu(buildMenu())
}

export function createTray(): void {
  if (tray) return

  const icon = nativeImage.createFromPath(appIcon).resize({ width: 32, height: 32, quality: 'best' })
  tray = new Tray(icon)
  tray.setToolTip('WE Manager')
  tray.setContextMenu(buildMenu())
  tray.on('click', toggleWindow)

  unsubscribe = [onPlaybackStateChanged(refreshTray), onPlaylistsChanged(refreshTray)]
}

export function destroyTray(): void {
  if (tray) {
    tray.destroy()
    tray = null
  }
  for (const stop of unsubscribe) stop()
  unsubscribe = []
}
