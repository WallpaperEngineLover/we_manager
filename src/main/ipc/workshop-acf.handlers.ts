import { ipcMain } from 'electron'
import { IpcChannels } from '@shared/ipc-channels'
import { checkStaleAcf, clearStaleAcf } from '../services/workshop-acf.service'

export function registerWorkshopAcfHandlers(): void {
  ipcMain.handle(IpcChannels.WORKSHOP_ACF_CHECK, () => checkStaleAcf())
  ipcMain.handle(IpcChannels.WORKSHOP_ACF_CLEAR, () => clearStaleAcf())
}
