import { ipcMain } from 'electron'
import { IpcChannels } from '@shared/ipc-channels'
import { takeLaunchIntent } from '../utils/launchIntent'

export function registerLaunchIntentHandlers(): void {
  ipcMain.handle(IpcChannels.EDITOR_COMMAND_PENDING, () => takeLaunchIntent('editor')?.command ?? null)
  ipcMain.handle(IpcChannels.WORKSHOP_PUBLISH_PENDING, () => takeLaunchIntent('publish')?.folder ?? null)
}
