import { BrowserWindow, dialog, ipcMain } from 'electron'
import * as os from 'os'
import * as path from 'path'
import { IpcChannels } from '@shared/ipc-channels'
import type { PlaylistFileKind } from '@shared/playlistFile'
import type { PlaylistSettings, ScreenTarget } from '@shared/types'
import * as playlists from '../services/playlist.service'
import * as player from '../services/playlist-player.service'
import * as transfer from '../services/playlist-transfer.service'
import { getWeConfigPath } from '../services/config.service'
import { t } from '../i18n'

const JSON_FILES = [{ name: 'JSON', extensions: ['json'] }]

function exportPath(title: string, format: PlaylistFileKind): string {
  if (format === 'wallpaper-engine') return transfer.installedWeConfig() ?? path.join(os.homedir(), 'config.json')
  const name = title.replace(/[/\\\0]/g, '_').replace(/^\.+/, '').trim()
  return path.join(os.homedir(), `${name || 'playlist'}.json`)
}

async function importFromDialog() {
  const result = await dialog.showOpenDialog(BrowserWindow.getFocusedWindow()!, {
    title: t('dialog.pickPlaylist'),
    defaultPath: transfer.installedWeConfig(),
    properties: ['openFile'],
    filters: JSON_FILES
  })
  if (result.canceled || result.filePaths.length === 0) return null
  return transfer.importPlaylistFile(result.filePaths[0])
}

async function exportFromDialog(id: string, format: PlaylistFileKind) {
  const playlist = playlists.getPlaylist(id)
  if (!playlist) return null
  const result = await dialog.showSaveDialog(BrowserWindow.getFocusedWindow()!, {
    title: t(format === 'wallpaper-engine' ? 'dialog.saveWePlaylist' : 'dialog.savePlaylist'),
    defaultPath: exportPath(playlist.title, format),
    filters: JSON_FILES
  })
  if (result.canceled || !result.filePath) return null
  return transfer.exportPlaylist(id, format, result.filePath)
}

export function registerPlaylistHandlers(): void {
  ipcMain.handle(IpcChannels.PLAYLIST_GET_ALL, () => playlists.getAllPlaylists())

  ipcMain.handle(IpcChannels.PLAYLIST_GET_ONE, (_e, id: string) => playlists.getPlaylist(id))

  ipcMain.handle(IpcChannels.PLAYLIST_CREATE, (_e, title: string) =>
    playlists.createPlaylist(title)
  )

  ipcMain.handle(IpcChannels.PLAYLIST_RENAME, (_e, id: string, title: string) =>
    playlists.renamePlaylist(id, title)
  )

  ipcMain.handle(IpcChannels.PLAYLIST_DELETE, (_e, id: string) => {
    for (const state of player.getPlaybackStates()) {
      if (state.playlistId === id) player.stopPlaylist(state.screen)
    }
    playlists.deletePlaylist(id)
    return { ok: true }
  })

  ipcMain.handle(
    IpcChannels.PLAYLIST_UPDATE_SETTINGS,
    (_e, id: string, patch: Partial<PlaylistSettings>) => {
      const updated = playlists.updatePlaylistSettings(id, patch)
      player.playlistEdited(id)
      return updated
    }
  )

  ipcMain.handle(IpcChannels.PLAYLIST_ADD_ITEMS, (_e, id: string, wallpaperIds: string[]) => {
    const updated = playlists.addItemsToPlaylist(id, wallpaperIds)
    player.playlistEdited(id)
    return updated
  })

  ipcMain.handle(IpcChannels.PLAYLIST_REMOVE_ITEMS, (_e, id: string, wallpaperIds: string[]) => {
    const updated = playlists.removeItemsFromPlaylist(id, wallpaperIds)
    player.playlistEdited(id)
    return updated
  })

  ipcMain.handle(
    IpcChannels.PLAYLIST_REORDER_ITEMS,
    (_e, id: string, orderedWallpaperIds: string[]) => {
      const updated = playlists.reorderPlaylistItems(id, orderedWallpaperIds)
      player.playlistEdited(id)
      return updated
    }
  )

  ipcMain.handle(
    IpcChannels.PLAYLIST_UPDATE_ITEM,
    (_e, id: string, wallpaperId: string, patch: { volume?: number; durationSec?: number; endMinute?: number }) => {
      const updated = playlists.updatePlaylistItem(id, wallpaperId, patch)
      player.playlistEdited(id)
      return updated
    }
  )

  ipcMain.handle(IpcChannels.PLAYLIST_START, (_e, id: string, screen?: ScreenTarget) =>
    player.startPlaylist(id, screen)
  )
  ipcMain.handle(IpcChannels.PLAYLIST_PLAY_ITEM, (_e, id: string, wallpaperId: string, screen?: ScreenTarget) =>
    player.playItem(id, wallpaperId, screen)
  )
  ipcMain.handle(IpcChannels.PLAYLIST_STOP, (_e, screen?: ScreenTarget) => player.stopPlaylist(screen))
  ipcMain.handle(IpcChannels.PLAYLIST_PAUSE, (_e, screen?: ScreenTarget) => player.pausePlaylist(screen))
  ipcMain.handle(IpcChannels.PLAYLIST_RESUME, (_e, screen?: ScreenTarget) => player.resumePlaylist(screen))
  ipcMain.handle(IpcChannels.PLAYLIST_NEXT, (_e, screen?: ScreenTarget) => player.nextItem(screen))
  ipcMain.handle(IpcChannels.PLAYLIST_PREVIOUS, (_e, screen?: ScreenTarget) => player.previousItem(screen))
  ipcMain.handle(IpcChannels.PLAYLIST_GET_STATE, () => player.getPlaybackStates())

  ipcMain.handle(IpcChannels.PLAYLIST_FIND_FOLDERS, () => transfer.findFolderPlaylists(getWeConfigPath()))
  ipcMain.handle(IpcChannels.PLAYLIST_RESTORE_FOLDERS, (_e, removeFolders: boolean) =>
    transfer.restoreFolderPlaylists(getWeConfigPath(), removeFolders)
  )
  ipcMain.handle(IpcChannels.PLAYLIST_IMPORT_FILE, () => importFromDialog())
  ipcMain.handle(IpcChannels.PLAYLIST_EXPORT_FILE, (_e, id: string, format: PlaylistFileKind) => exportFromDialog(id, format))
}
