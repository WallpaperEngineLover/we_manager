import * as fs from 'fs'
import * as path from 'path'
import { isInsideDir } from './contained'
import { execFileAsync } from './exec'
import { hostCommand, isFlatpak } from './flatpak'
import { isGone, looksUnmounted, resolveLinks } from './fsutil'

// a Flatpak's sandbox has no fstab
async function readSystemFile(file: string): Promise<string> {
  if (!isFlatpak()) return fs.promises.readFile(file, 'utf8')
  const [cmd, args] = hostCommand('cat', [file])
  return (await execFileAsync(cmd, args, { timeout: 5000 })).stdout
}

async function mountPoints(file: string): Promise<string[]> {
  const fields = (await readSystemFile(file)).split('\n').map((line) => line.trim().split(/\s+/))
  return fields
    // autofs is only the trap that mounts the drive on access
    .filter(([device, point, type]) => !device.startsWith('#') && point?.startsWith('/') && type !== 'autofs')
    .map(([, point]) => path.resolve(point.replace(/\\([0-7]{3})/g, (_m, octal: string) => String.fromCharCode(parseInt(octal, 8)))))
}

async function isBelowUnmounted(dir: string): Promise<boolean> {
  try {
    const [listed, mounted] = await Promise.all([mountPoints('/etc/fstab'), mountPoints('/proc/self/mounts')])
    const spellings = [path.resolve(dir), resolveLinks(path.resolve(dir))]
    return listed
      .filter((point) => spellings.some((spelling) => isInsideDir(point, spelling, true)))
      .some((point) => !mounted.includes(point) && !mounted.includes(resolveLinks(point)))
  } catch {
    return false
  }
}

/** Something new must not go here. An empty folder alone says nothing, its files can have been deleted by hand */
export async function isDriveMissing(root: string): Promise<boolean> {
  return (await isGone(root)) || ((await looksUnmounted(root)) && (await isBelowUnmounted(root)))
}
