export function openExternal(url: string): void {
  window.electronAPI.shell.openExternal(url).catch(console.error)
}
