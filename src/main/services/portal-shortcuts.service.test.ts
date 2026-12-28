import { EventEmitter } from 'events'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { PassThrough } from 'stream'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ spawned: [] as { file: string; args: string[] }[], child: null as unknown, flatpak: false, broken: false }))

function fakeChild() {
  return Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn<() => void>() })
}

let child: ReturnType<typeof fakeChild>

vi.mock('child_process', () => ({
  spawn: (file: string, args: string[]) => {
    if (h.broken) throw new Error('ENOSPC')
    h.spawned.push({ file, args })
    return h.child
  }
}))
vi.mock('electron', () => ({ app: { getPath: () => '/nowhere' } }))
vi.mock('../utils/flatpak', () => ({ isFlatpak: () => h.flatpak, hostCommand: () => ['flatpak-spawn', []] }))
vi.mock('../utils/platform', () => ({ appImageFreeEnv: (env: NodeJS.ProcessEnv) => env, runningAppImage: () => undefined }))

const { bindPortalShortcuts, dropShadowingMenuEntry, ensureMenuEntry, hyprlandBind, xdgTrigger } = await import('./portal-shortcuts.service')

const events = () => ({
  bound: vi.fn<(ids: string[], unassigned: string[]) => void>(),
  activated: vi.fn<(id: string) => void>(),
  failed: vi.fn<(problem: string) => void>()
})

const shortcuts = [{ id: 'next-Ctrl+Alt+PageDown', description: 'Next', combo: 'Ctrl+Alt+PageDown' }]
const settle = () => new Promise((resolve) => setImmediate(resolve))

beforeEach(() => {
  h.spawned = []
  h.broken = false
  child = fakeChild()
  h.child = child
})

function dataDirs() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-id-'))
  const home = path.join(root, 'home')
  const system = path.join(root, 'system')
  fs.mkdirSync(path.join(home, 'applications'), { recursive: true })
  fs.mkdirSync(path.join(system, 'applications'), { recursive: true })
  return { root, home, system, env: { XDG_DATA_HOME: home, XDG_DATA_DIRS: system, APPIMAGE: '/apps/WE-Manager.AppImage' } }
}
const entry = (dir: string, name: string, exec: string) =>
  fs.writeFileSync(path.join(dir, 'applications', name), `[Desktop Entry]\nType=Application\nExec=${exec}\n`)

const written = (home: string) => path.join(home, 'applications', 'we-manager.desktop')

describe('ensureMenuEntry', () => {
  it('writes a hidden entry that starts the AppImage when there is none of its name', () => {
    const { root, home, env } = dataDirs()
    entry(home, 'we_manager.desktop', '/apps/WE-Manager.AppImage %U')
    ensureMenuEntry(env, env.APPIMAGE)
    const text = fs.readFileSync(written(home), 'utf8')
    expect(text).toContain('Exec=/apps/WE-Manager.AppImage %U')
    expect(text).toContain('NoDisplay=true')
    fs.rmSync(root, { recursive: true })
  })

  it('leaves an existing entry and anything outside an AppImage alone', () => {
    const { root, home, system, env } = dataDirs()
    ensureMenuEntry(env, undefined)
    expect(fs.existsSync(written(home))).toBe(false)
    entry(system, 'we-manager.desktop', 'we-manager %U')
    ensureMenuEntry(env, env.APPIMAGE)
    expect(fs.existsSync(written(home))).toBe(false)
    fs.rmSync(root, { recursive: true })
  })

  it('follows an AppImage that got another name', () => {
    const { root, home, env } = dataDirs()
    ensureMenuEntry(env, '/apps/WE-Manager-1.AppImage')
    ensureMenuEntry(env, '/apps/WE-Manager-2.AppImage')
    expect(fs.readFileSync(written(home), 'utf8')).toContain('Exec=/apps/WE-Manager-2.AppImage %U')
    entry(home, 'we-manager.desktop', '/apps/by-hand.AppImage')
    ensureMenuEntry(env, '/apps/WE-Manager-2.AppImage')
    expect(fs.readFileSync(written(home), 'utf8')).toContain('Exec=/apps/by-hand.AppImage')
    fs.rmSync(root, { recursive: true })
  })

  it('takes its hidden entry away once a package brings one of the same name, and only its own', () => {
    const { root, home, system, env } = dataDirs()
    ensureMenuEntry(env, env.APPIMAGE)
    entry(system, 'we-manager.desktop', 'we-manager %U')
    dropShadowingMenuEntry(env)
    expect(fs.existsSync(written(home))).toBe(false)
    entry(home, 'we-manager.desktop', 'we-manager %U')
    dropShadowingMenuEntry(env)
    expect(fs.existsSync(written(home))).toBe(true)
    fs.rmSync(root, { recursive: true })
  })
})

describe('hyprlandBind', () => {
  it('writes the config line Hyprland needs, under the Flatpak id inside the Flatpak', () => {
    expect(hyprlandBind('next-Ctrl+Alt+PageDown', 'Ctrl+Alt+PageDown')).toBe('bind = CTRL ALT, Page_Down, global, we-manager:next-Ctrl+Alt+PageDown')
    expect(hyprlandBind('stop-Super+S', 'Super+S')).toBe('bind = SUPER, s, global, we-manager:stop-Super+S')
    h.flatpak = true
    process.env.FLATPAK_ID = 'io.example.App'
    try {
      expect(hyprlandBind('next-F9', 'F9')).toBe('bind = , F9, global, io.example.App:next-F9')
    } finally {
      h.flatpak = false
      delete process.env.FLATPAK_ID
    }
  })
})

describe('xdgTrigger', () => {
  it.each([
    ['Ctrl+Alt+P', 'CTRL+ALT+p'],
    ['Ctrl+Alt+PageDown', 'CTRL+ALT+Page_Down'],
    ['Super+Shift+7', 'LOGO+SHIFT+7'],
    ['Ctrl+Enter', 'CTRL+Return'],
    ['Alt+Plus', 'ALT+plus'],
    ['Ctrl+,', 'CTRL+comma'],
    ['F9', 'F9'],
    ['Ctrl+Shift+?', 'CTRL+SHIFT+question'],
    ['Ctrl+#', 'CTRL+numbersign'],
    ['Ctrl+\\', 'CTRL+backslash'],
    ['Ctrl+~', 'CTRL+asciitilde'],
    ['Ctrl+num7', 'CTRL+KP_7'],
    ['Alt+numdec', 'ALT+KP_Decimal'],
    ['MediaNextTrack', 'XF86AudioNext']
  ])('spells %s as %s', (combo, trigger) => {
    expect(xdgTrigger(combo)).toBe(trigger)
  })
})

describe('bindPortalShortcuts', () => {
  it('hands the shortcuts to the helper and reads its answers', async () => {
    const seen = events()
    bindPortalShortcuts(shortcuts, seen)
    expect(h.spawned[0].file).toBe('python3')
    expect(h.spawned[0].args.slice(1)).toEqual(['we-manager', '[["next-Ctrl+Alt+PageDown","Next","CTRL+ALT+Page_Down"]]'])
    child.stdout.write('{"bound": ["next-Ctrl+Alt+PageDown"]}\nnoise\n{"activated": "next-Ctrl+Alt+PageDown"}\n')
    await settle()
    expect(seen.bound).toHaveBeenCalledWith(['next-Ctrl+Alt+PageDown'], [])
    expect(seen.activated).toHaveBeenCalledWith('next-Ctrl+Alt+PageDown')
    expect(seen.failed).not.toHaveBeenCalled()
  })

  it('passes on ids bound without a key and asks for a fresh start when told to', async () => {
    const seen = events()
    bindPortalShortcuts(shortcuts, seen, true)
    expect(h.spawned[0].args.at(-1)).toBe('--ask-again')
    child.stdout.write('{"bound": ["next-Ctrl+Alt+PageDown"], "unassigned": ["next-Ctrl+Alt+PageDown"]}\n')
    await settle()
    expect(seen.bound).toHaveBeenCalledWith(['next-Ctrl+Alt+PageDown'], ['next-Ctrl+Alt+PageDown'])
  })

  it.each([
    [2, 'missingPython'],
    [3, 'unavailable'],
    [4, 'noMenuEntry'],
    [5, 'declined'],
    [null, 'unavailable']
  ])('reports exit code %s as %s', (code, problem) => {
    const seen = events()
    bindPortalShortcuts(shortcuts, seen)
    child.emit('close', code)
    expect(seen.failed).toHaveBeenCalledExactlyOnceWith(problem)
  })

  it('reports a missing python once', () => {
    const seen = events()
    bindPortalShortcuts(shortcuts, seen)
    child.emit('error', Object.assign(new Error('spawn python3 ENOENT'), { code: 'ENOENT' }))
    child.emit('close', -2)
    expect(seen.failed).toHaveBeenCalledExactlyOnceWith('missingPython')
  })

  it('reports a helper that cannot even be started', () => {
    h.broken = true
    const seen = events()
    expect(bindPortalShortcuts(shortcuts, seen)).toBeTypeOf('function')
    expect(seen.failed).toHaveBeenCalledExactlyOnceWith('unavailable')
  })

  it('stays quiet once released', async () => {
    const seen = events()
    bindPortalShortcuts(shortcuts, seen)()
    child.stdout.write('{"activated": "next-Ctrl+Alt+PageDown"}\n')
    child.emit('close', null)
    await settle()
    expect(child.kill).toHaveBeenCalledOnce()
    expect(seen.activated).not.toHaveBeenCalled()
    expect(seen.failed).not.toHaveBeenCalled()
  })
})
