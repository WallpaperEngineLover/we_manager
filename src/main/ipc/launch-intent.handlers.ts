import { ipcMain } from 'electron'
import { IpcChannels } from '@shared/ipc-channels'
import { pullLaunchIntent } from '../utils/launchIntent'

export function registerLaunchIntentHandlers(): void {
  ipcMain.handle(IpcChannels.EDITOR_COMMAND_PENDING, () => pullLaunchIntent('editor')?.command ?? null)
  ipcMain.handle(IpcChannels.WORKSHOP_PUBLISH_PENDING, () => pullLaunchIntent('publish')?.folder ?? null)
}
