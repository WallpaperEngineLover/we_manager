import * as fs from 'fs'
import * as path from 'path'
import { writeFileAtomicSync } from './fsync'
import { dataHome } from './xdg'

function getEditorToolsDir(): string {
  return path.join(dataHome(), 'we-manager', 'tools')
}

export const VIDEO_CLI_NAME = 'video-optimize-cli.mjs'

/**
 * Puts the headless video optimizer (tools/video-optimize-cli, a single file run with node) where the linux-wallpaperengine editor looks for
 * it. The app's own copy lives in a read-only place that changes per install (an AppImage mounts under a new path on every start), so
 * it is copied here, and only when the content differs. Returns whether the file at the target is the current one.
 */
export function installVideoCli(source: string, targetDir = getEditorToolsDir()): boolean {
  try {
    const content = fs.readFileSync(source)
    const target = path.join(targetDir, VIDEO_CLI_NAME)
    try {
      if (fs.readFileSync(target).equals(content)) return true
    } catch {
    }
    fs.mkdirSync(targetDir, { recursive: true })
    writeFileAtomicSync(target, content, { tmpSuffix: `.${process.pid}.partial` })
    return true
  } catch (err) {
    console.warn('[EditorTools] Could not install the video tools:', (err as Error).message)
    return false
  }
}
