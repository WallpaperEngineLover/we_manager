import { ipcMain } from 'electron'
import { IpcChannels } from '@shared/ipc-channels'
import { isPlaybackHotkey, type HotkeyAction, type PlaybackHotkey } from '@shared/hotkeys'
import * as hotkeys from '../services/hotkeys.service'

export function registerHotkeyHandlers(): void {
  ipcMain.handle(IpcChannels.HOTKEYS_GET, () => hotkeys.getHotkeyState())
  ipcMain.handle(IpcChannels.HOTKEYS_SET, (_e, action: HotkeyAction, combo: string) => hotkeys.setHotkey(action, combo))
  ipcMain.handle(IpcChannels.HOTKEYS_RESET, () => hotkeys.resetHotkeys())
  ipcMain.handle(IpcChannels.HOTKEYS_SET_SYSTEM_WIDE, (_e, enabled: boolean) => hotkeys.setSystemWideHotkeys(enabled))
  ipcMain.handle(IpcChannels.HOTKEYS_SUSPEND, (_e, suspended: boolean) => hotkeys.suspendHotkeys(suspended))
  ipcMain.handle(IpcChannels.HOTKEYS_RUN, (_e, action: PlaybackHotkey) =>
    isPlaybackHotkey(action) ? hotkeys.runPlaybackHotkey(action, 'window') : undefined
  )
}
