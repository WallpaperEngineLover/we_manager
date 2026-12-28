import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeMounts } from '../test-utils/fakeMounts'

vi.mock('electron', () => ({ app: { getPath: () => os.tmpdir() } }))

const { isDriveMissing } = await import('./mounts')

let tmp = ''
let drive = ''

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wem-mounts-')))
  drive = path.join(tmp, 'my drive')
  fs.mkdirSync(path.join(drive, 'backups'), { recursive: true })
})
afterEach(() => {
  vi.restoreAllMocks()
  fs.rmSync(tmp, { recursive: true, force: true })
})

describe('isDriveMissing', () => {
  const escaped = (dir: string): string => dir.replaceAll(' ', '\\040')

  it('is true for an empty folder at or below a mount point of fstab with nothing mounted', async () => {
    fakeMounts(['# /dev/sda1 / ext4', '', escaped(drive)], ['/'])
    expect(await isDriveMissing(path.join(drive, 'backups'))).toBe(true)
    fs.rmdirSync(path.join(drive, 'backups'))
    expect(await isDriveMissing(drive)).toBe(true)
  })

  it('is false once it is mounted, for a folder with files and for one fstab does not know', async () => {
    fakeMounts([escaped(drive)], [escaped(drive)])
    expect(await isDriveMissing(drive)).toBe(false)
    vi.restoreAllMocks()

    fakeMounts([escaped(drive), 'UUID=1 none swap sw 0 0'], ['/'])
    expect(await isDriveMissing(tmp)).toBe(false)
    fs.mkdirSync(path.join(drive, 'backups', '1'))
    expect(await isDriveMissing(path.join(drive, 'backups'))).toBe(false)
  })

  it('does not take the trap of an automount for the drive', async () => {
    fakeMounts([escaped(drive)], [`systemd-1 ${escaped(drive)} autofs rw 0 0`])
    expect(await isDriveMissing(path.join(drive, 'backups'))).toBe(true)
  })

  it('knows a mounted drive under a linked path', async () => {
    fs.symlinkSync(drive, path.join(tmp, 'link'))
    fakeMounts([path.join(tmp, 'link')], [escaped(drive)])
    expect(await isDriveMissing(path.join(tmp, 'link', 'backups'))).toBe(false)
  })

  it('is true for a folder that is not there and false when nothing can be read', async () => {
    expect(await isDriveMissing(path.join(tmp, 'gone'))).toBe(true)
    vi.spyOn(fs.promises, 'readFile').mockRejectedValue(new Error('EACCES'))
    expect(await isDriveMissing(drive)).toBe(false)
  })
})
