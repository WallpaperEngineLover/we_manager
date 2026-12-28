import * as fs from 'fs'
import { vi } from 'vitest'

const readFile = fs.promises.readFile

/** What /etc/fstab and /proc/self/mounts say, given as lines or as the mount points alone */
export function fakeMounts(listed: string[], mounted: string[] = []): void {
  const lines = (points: string[]): string => points.map((line) => (line.startsWith('/') ? `/dev/sdb1 ${line} ext4 defaults 0 0` : line)).join('\n')
  vi.spyOn(fs.promises, 'readFile').mockImplementation((async (file: string, options: BufferEncoding) => {
    if (file === '/etc/fstab') return lines(listed)
    if (file === '/proc/self/mounts') return lines(mounted)
    return readFile(file, options)
  }) as typeof fs.promises.readFile)
}
