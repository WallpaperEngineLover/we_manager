import { app } from 'electron'
import { sessionEnv } from './platform'

export function onX11(): boolean {
  const ozone = app.commandLine.getSwitchValue('ozone-platform')
  if (ozone) return ozone === 'x11'
  return !sessionEnv().waylandDisplay
}
