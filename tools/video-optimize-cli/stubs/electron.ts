export const screen = { getAllDisplays: (): never[] => [] }
export type BrowserWindow = { isDestroyed(): boolean; webContents: { send(channel: string, payload: unknown): void } }
