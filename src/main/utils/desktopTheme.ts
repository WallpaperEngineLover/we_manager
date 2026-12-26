import { nativeTheme } from 'electron'
import { desktopPrefersDark } from './platform'

export function desktopIsDark(): boolean {
  return desktopPrefersDark() ?? nativeTheme.shouldUseDarkColors
}
