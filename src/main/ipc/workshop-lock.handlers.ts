import { ipcMain } from 'electron'
import { IpcChannels } from '@shared/ipc-channels'
import {
  dismissPending,
  getWorkshopLockState,
  requestLock,
  setLockEnabled,
  unlockWorkshop
} from '../services/workshop-lock.service'

export function registerWorkshopLockHandlers(): void {
  ipcMain.handle(IpcChannels.WORKSHOP_LOCK_GET, () => getWorkshopLockState())
  ipcMain.handle(IpcChannels.WORKSHOP_LOCK_SET_ENABLED, (_e, enabled: boolean) => setLockEnabled(enabled))
  ipcMain.handle(IpcChannels.WORKSHOP_LOCK_LOCK, () => requestLock())
  ipcMain.handle(IpcChannels.WORKSHOP_LOCK_UNLOCK, () => unlockWorkshop())
  ipcMain.handle(IpcChannels.WORKSHOP_LOCK_DISMISS, (_e, id?: string) => dismissPending(id))
}
