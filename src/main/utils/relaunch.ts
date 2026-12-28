import * as os from 'os'
import { app } from 'electron'
import { isDirSync } from './fsutil'
import { appImageFreeEnv, runningAppImage } from './platform'
import { spawnDetached } from './spawnDetached'

const APPIMAGE_VARIABLES = ['APPDIR', 'APPIMAGE', 'ARGV0', 'OWD']
const PATH_LISTS = ['PATH', 'LD_LIBRARY_PATH', 'XDG_DATA_DIRS', 'GSETTINGS_SCHEMA_DIR']

/** Electron's relaunch sets no_new_privs, so an AppImage couldn't mount itself (setuid fusermount); started here */
export function relaunchApp(args: string[] = process.argv.slice(1), quit: 'quit' | 'exit' = 'quit'): void {
  const appImage = runningAppImage()
  if (appImage) {
    const startedIn = process.env.OWD
    app.releaseSingleInstanceLock()
    const child = spawnDetached(appImage, args, {
      stdio: 'ignore',
      cwd: startedIn && isDirSync(startedIn) ? startedIn : os.homedir(),
      env: appImageFreeEnv(process.env, { dropVars: APPIMAGE_VARIABLES, pathLists: PATH_LISTS })
    })
    child.on('error', (err) => { console.error('[Main] restarting the AppImage failed:', err) })
    child.unref()
  } else {
    app.relaunch({ args })
  }
  if (quit === 'exit') app.exit(0)
  else app.quit()
}
