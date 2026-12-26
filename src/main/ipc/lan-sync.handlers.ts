import { ipcMain } from 'electron'
import { IpcChannels } from '@shared/ipc-channels'
import { errorText } from '@shared/ipcError'
import type { LanCommand, LanSyncSettings } from '@shared/lanSync'
import * as lanSync from '../services/lan-sync.service'
import { userCommand } from '../services/playback-control'

export function registerLanSyncHandlers(): void {
  ipcMain.handle(IpcChannels.LAN_SYNC_GET, () => ({
    settings: lanSync.getSettings(),
    status: lanSync.getLanSyncStatus()
  }))

  ipcMain.handle(IpcChannels.LAN_SYNC_SET, (_e, patch: Partial<LanSyncSettings>) => lanSync.updateLanSync(patch))

  ipcMain.handle(IpcChannels.LAN_SYNC_DISCOVER, (_e, port: number) => lanSync.discoverLanServers(port))

  ipcMain.handle(IpcChannels.LAN_SYNC_COMMAND, async (_e, command: LanCommand) => {
    try {
      await userCommand(command)
    } catch (error) {
      console.warn(`[LAN sync] ${command} failed:`, errorText(error))
    }
  })
}
