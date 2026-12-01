import type { BrowserWindow, WebContents } from 'electron'
import { IpcChannels } from '@shared/ipc-channels'
import type { LweInstallProgress } from '@shared/types'

let mainWindow: BrowserWindow | null = null

export function setMainWindow(win: BrowserWindow | null): void {
  mainWindow = win
}

export function getMainWindow(): BrowserWindow | null {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
}

// the window may be gone by the time a background job reports
export function notifyWindow(win: BrowserWindow | null | undefined, channel: string, ...args: unknown[]): void {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args)
}

export function notifyContents(contents: WebContents, channel: string, ...args: unknown[]): void {
  if (!contents.isDestroyed()) contents.send(channel, ...args)
}

// the arguments are evaluated before the window is looked at: guard a call whose argument does work with getMainWindow()
export function sendToRenderer(channel: string, ...args: unknown[]): void {
  notifyWindow(mainWindow, channel, ...args)
}

export function sendInstallProgress(win: BrowserWindow | null | undefined, progress: LweInstallProgress): void {
  notifyWindow(win, IpcChannels.EVENT_LWE_INSTALL_PROGRESS, progress)
}
