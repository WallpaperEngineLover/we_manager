import { ipcMain } from 'electron'
import { IpcChannels } from '@shared/ipc-channels'
import { getEditorStatus, launchEditor } from '../services/editor.service'

export function registerEditorHandlers(): void {
  ipcMain.handle(IpcChannels.EDITOR_STATUS, () => getEditorStatus())
  ipcMain.handle(IpcChannels.EDITOR_LAUNCH, () => launchEditor())
}
