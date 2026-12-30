import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { isTreeLocked, setTreeWritable } from '../utils/workshopLock'

let home = ''
let workshopPath = ''
let markedPath = ''
let enabled = true

vi.mock('./config.service', () => ({
  getWorkshopLockEnabled: () => enabled,
  setWorkshopLockEnabled: (on: boolean) => { enabled = on },
  getWorkshopLockedPath: () => markedPath,
  setWorkshopLockedPath: (folder: string) => { markedPath = folder },
  getSteamIdentity: () => 'wallpaper-engine'
}))
vi.mock('./steam.service', () => ({ isSteamRunning: () => false, getSubscribedItems: async () => [] }))
vi.mock('./library.service', () => ({ getWallpaper: () => null }))
vi.mock('./workshop-verify.service', () => ({ restoreRepairStashes: async () => {} }))
vi.mock('../utils/paths', () => ({ getWorkshopPath: () => workshopPath }))
vi.mock('../i18n', () => ({ t: (key: string) => key }))

const win = { isDestroyed: () => false, webContents: { send: () => {} } } as never

const CONTENT = path.join('steamapps', 'workshop', 'content', '431960')

function makeLibrary(steamRoot: string): string {
  const content = path.join(steamRoot, CONTENT)
  fs.mkdirSync(path.join(content, '111', 'assets'), { recursive: true })
  fs.writeFileSync(path.join(content, '111', 'project.json'), '{}')
  fs.writeFileSync(path.join(content, '111', 'assets', 'scene.pkg'), 'data')
  return content
}

async function freshService(): Promise<typeof import('./workshop-lock.service')> {
  vi.resetModules()
  const service = await import('./workshop-lock.service')
  const { setMainWindow } = await import('../utils/notifyWindow')
  setMainWindow(win)
  return service
}

function expectLocked(content: string): void {
  expect(() => fs.mkdirSync(path.join(content, '222'))).toThrow(/EACCES/)
  expect(() => fs.rmSync(path.join(content, '111'), { recursive: true })).toThrow(/EACCES/)
  expect(() => fs.renameSync(path.join(content, '111'), path.join(content, '.reverify-111'))).toThrow(/EACCES/)
  expect(() => fs.unlinkSync(path.join(content, '111', 'project.json'))).toThrow(/EACCES/)
  expect(fs.existsSync(path.join(content, '111', 'assets', 'scene.pkg'))).toBe(true)
}

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'workshop-lock-env-'))
  enabled = true
})

afterEach(async () => {
  vi.restoreAllMocks()
  delete process.env.FLATPAK_ID
  await setTreeWritable(home, true)
  fs.rmSync(home, { recursive: true, force: true })
})

describe.skipIf(process.getuid?.() === 0)('where Steam keeps the workshop', () => {
  const layouts: [string, string][] = [
    ['native Steam', '.local/share/Steam'],
    ['Flatpak Steam', '.var/app/com.valvesoftware.Steam/.local/share/Steam'],
    ['Snap Steam', 'snap/steam/common/.local/share/Steam'],
    ['a library on another disk', 'games/SteamLibrary']
  ]

  for (const [name, steamRoot] of layouts) {
    it(`locks and unlocks ${name}`, async () => {
      const content = makeLibrary(path.join(home, steamRoot))
      workshopPath = content
      const service = await freshService()
      await service.initWorkshopLock()

      expect(service.getWorkshopLockState()).toMatchObject({ supported: true, locked: true, error: null })
      expectLocked(content)

      await service.unlockWorkshop()
      fs.mkdirSync(path.join(content, '222'))
      fs.rmSync(path.join(content, '111'), { recursive: true })
    })
  }

  it('works the same inside a Flatpak sandbox', async () => {
    process.env.FLATPAK_ID = 'io.github.WallpaperEngineLover.we_manager'
    const content = makeLibrary(path.join(home, '.var/app/com.valvesoftware.Steam/.local/share/Steam'))
    workshopPath = content
    const service = await freshService()
    await service.initWorkshopLock()
    expect(service.getWorkshopLockState().locked).toBe(true)
    expectLocked(content)
  })

  it('follows ~/.steam/steam, a symlink to the real Steam folder', async () => {
    const real = path.join(home, '.local/share/Steam')
    const content = makeLibrary(real)
    fs.mkdirSync(path.join(home, '.steam'))
    fs.symlinkSync(real, path.join(home, '.steam/steam'))
    workshopPath = path.join(home, '.steam/steam', CONTENT)
    const service = await freshService()
    await service.initWorkshopLock()

    expect(service.getWorkshopLockState().locked).toBe(true)
    expectLocked(content)
  })

  it('locks the folder a symlinked workshop folder points at', async () => {
    const content = makeLibrary(path.join(home, 'disk2/SteamLibrary'))
    workshopPath = path.join(home, 'workshop-link')
    fs.symlinkSync(content, workshopPath)
    const service = await freshService()
    await service.initWorkshopLock()

    expect(service.getWorkshopLockState()).toMatchObject({ locked: true, error: null })
    expectLocked(content)
    await service.unlockWorkshop()
    fs.mkdirSync(path.join(content, '222'))
  })
})

describe.skipIf(process.getuid?.() === 0)('when chmod does not work', () => {
  it('says so and stays unlocked on a filesystem that ignores it (vfat, exFAT, NTFS mounts)', async () => {
    const content = makeLibrary(path.join(home, 'Steam'))
    workshopPath = content
    vi.spyOn(fs.promises, 'chmod').mockResolvedValue()
    const service = await freshService()
    await service.initWorkshopLock()

    const state = service.getWorkshopLockState()
    expect(state.locked).toBe(false)
    expect(state.error).toBe('workshopLock.failed')
    service.reportBlocked('subscribe', '222')
    expect(service.getWorkshopLockState().pending).toEqual([])
    fs.mkdirSync(path.join(content, '222'))
  })

  it('says so when the folder refuses the change (read-only mount, not the owner)', async () => {
    const content = makeLibrary(path.join(home, 'Steam'))
    workshopPath = content
    const denied = Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' })
    vi.spyOn(fs.promises, 'chmod').mockRejectedValue(denied)
    const service = await freshService()
    await service.initWorkshopLock()

    expect(service.getWorkshopLockState()).toMatchObject({ locked: false, error: 'workshopLock.failed' })
  })

  it('stays locked and reports it when only some files refuse', async () => {
    const content = makeLibrary(path.join(home, 'Steam'))
    workshopPath = content
    const real = fs.promises.chmod.bind(fs.promises)
    vi.spyOn(fs.promises, 'chmod').mockImplementation(async (target, mode) => {
      if (String(target).endsWith('scene.pkg')) throw new Error('EPERM: operation not permitted')
      return real(target, mode)
    })
    const service = await freshService()
    await service.initWorkshopLock()

    expect(service.getWorkshopLockState()).toMatchObject({ locked: true, error: 'workshopLock.partial' })
    expect(() => fs.mkdirSync(path.join(content, '222'))).toThrow(/EACCES/)
  })

  it('keeps the items locked when the workshop folder itself and one item belong to root', async () => {
    const content = makeLibrary(path.join(home, 'Steam'))
    fs.mkdirSync(path.join(content, '333'))
    workshopPath = content
    const real = fs.promises.chmod.bind(fs.promises)
    vi.spyOn(fs.promises, 'chmod').mockImplementation(async (target, mode) => {
      if (target === content || target === path.join(content, '333')) throw new Error('EPERM: operation not permitted')
      return real(target, mode)
    })
    const itemsLocked = (): void => {
      expect(() => fs.unlinkSync(path.join(content, '111', 'project.json'))).toThrow(/EACCES/)
      expect(() => fs.unlinkSync(path.join(content, '111', 'assets', 'scene.pkg'))).toThrow(/EACCES/)
    }

    await (await freshService()).initWorkshopLock()
    itemsLocked()

    const service = await freshService()
    await service.initWorkshopLock()
    expect(service.getWorkshopLockState()).toMatchObject({ locked: true, error: 'workshopLock.partial' })
    itemsLocked()

    await service.unlockWorkshop()
    expect(service.getWorkshopLockState()).toMatchObject({ locked: false, error: null })
    fs.rmSync(path.join(content, '111'), { recursive: true })
  })

  it('is not offered to root, whose access ignores the mode bits', async () => {
    const content = makeLibrary(path.join(home, 'Steam'))
    workshopPath = content
    vi.spyOn(process, 'getuid').mockReturnValue(0)
    const chmod = vi.spyOn(fs.promises, 'chmod')
    const service = await freshService()
    await service.initWorkshopLock()

    expect(service.getWorkshopLockState()).toMatchObject({ supported: false, enabled: false, locked: false })
    expect(chmod).not.toHaveBeenCalled()
  })
})

describe.skipIf(process.getuid?.() === 0)('after the app quits', () => {
  it('leaves the folder locked, and the next start keeps it so', async () => {
    const content = makeLibrary(path.join(home, 'Steam'))
    workshopPath = content
    const first = await freshService()
    await first.initWorkshopLock()
    expect(await isTreeLocked(content)).toBe(true)

    expect(await isTreeLocked(content)).toBe(true)
    expectLocked(content)

    const chmod = vi.spyOn(fs.promises, 'chmod')
    const second = await freshService()
    await second.initWorkshopLock()
    expect(second.getWorkshopLockState()).toMatchObject({ locked: true, error: null })
    expect(chmod).not.toHaveBeenCalled()
    expectLocked(content)
  })

  it('never unlocks from the quit handlers', () => {
    const main = fs.readFileSync(path.join(__dirname, '..', 'index.ts'), 'utf8')
    expect(main).not.toMatch(/unlockWorkshop|setLockEnabled/)
    for (const file of ['tray.service.ts', 'lwe-instances.ts', 'config.service.ts']) {
      const source = fs.readFileSync(path.join(__dirname, file), 'utf8')
      expect(source).not.toMatch(/unlockWorkshop|setTreeWritable/)
    }
  })
})

describe('the option', () => {
  it('does not lock at start when it was never turned on', async () => {
    enabled = false
    workshopPath = makeLibrary(path.join(home, 'Steam'))
    const chmod = vi.spyOn(fs.promises, 'chmod')
    const service = await freshService()
    await service.initWorkshopLock()
    expect(service.getWorkshopLockState().locked).toBe(false)
    expect(chmod).not.toHaveBeenCalled()
  })
})

describe('the Flatpak manifest', () => {
  const manifest = fs.readFileSync(
    path.join(__dirname, '..', '..', '..', 'packaging', 'flatpak', 'io.github.WallpaperEngineLover.we_manager.yml'),
    'utf8'
  )
  const grants = manifest.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('- --filesystem='))

  it('gives write access to where Steam keeps its workshop, which chmod needs', () => {
    expect(grants).toContain('- --filesystem=home')
    expect(grants).toContain('- --filesystem=~/.var/app/com.valvesoftware.Steam')
    for (const mount of ['/mnt', '/media', '/run/media']) expect(grants).toContain(`- --filesystem=${mount}`)
    expect(grants.filter((g) => g.endsWith(':ro') && /home|Steam|\/mnt|\/media/.test(g))).toEqual([])
  })
})
