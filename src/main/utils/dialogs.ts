import { BrowserWindow, dialog, type OpenDialogOptions, type SaveDialogOptions } from 'electron'

function parentWindow(fallback: BrowserWindow | null): BrowserWindow | null {
  return BrowserWindow.getFocusedWindow() ?? fallback
}

export async function pickFiles(options: OpenDialogOptions, fallback: BrowserWindow | null = null): Promise<string[]> {
  const win = parentWindow(fallback)
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
  return result.canceled ? [] : result.filePaths
}

export async function pickOne(options: OpenDialogOptions, fallback: BrowserWindow | null = null): Promise<string | null> {
  return (await pickFiles(options, fallback))[0] ?? null
}

export async function pickSavePath(options: SaveDialogOptions, fallback: BrowserWindow | null = null): Promise<string | null> {
  const win = parentWindow(fallback)
  const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
  return result.canceled || !result.filePath ? null : result.filePath
}
