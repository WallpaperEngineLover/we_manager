import { ipcMain } from 'electron'
import { IpcChannels } from '@shared/ipc-channels'
import type { LanSyncSettings } from '@shared/lanSync'
import * as lanSync from '../services/lan-sync.service'

export function registerLanSyncHandlers(): void {
  ipcMain.handle(IpcChannels.LAN_SYNC_GET, () => ({
    settings: lanSync.getSettings(),
    status: lanSync.getLanSyncStatus()
  }))

  ipcMain.handle(IpcChannels.LAN_SYNC_SET, (_e, patch: Partial<LanSyncSettings>) => lanSync.updateLanSync(patch))

  ipcMain.handle(IpcChannels.LAN_SYNC_DISCOVER, (_e, port: number) => lanSync.discoverLanServers(port))
}
