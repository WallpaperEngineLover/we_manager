import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listDesktopApplications } from './shortcuts.service'

const sandbox = vi.hoisted(() => ({ flatpak: false }))
vi.mock('../utils/flatpak', () => ({ isFlatpak: () => sandbox.flatpak }))

let root: string
const savedEnv = { user: process.env.HOME, home: process.env.XDG_DATA_HOME, dirs: process.env.XDG_DATA_DIRS }

function writeEntry(dataDir: string, name: string, body: string): void {
  const dir = path.join(root, dataDir, 'applications')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, name), `[Desktop Entry]\n${body}\n`)
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'wem-apps-'))
  process.env.XDG_DATA_HOME = path.join(root, 'home')
  process.env.XDG_DATA_DIRS = path.join(root, 'system')
})

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true })
  sandbox.flatpak = false
  process.env.HOME = savedEnv.user
  process.env.XDG_DATA_HOME = savedEnv.home
  process.env.XDG_DATA_DIRS = savedEnv.dirs
})

describe('listDesktopApplications', () => {
  it('lists visible apps sorted by name', () => {
    writeEntry('system', 'zed.desktop', 'Type=Application\nName=Zed\nExec=zed')
    writeEntry('system', 'alpha.desktop', 'Type=Application\nName=Alpha\nName[de]=Alpha DE\nExec=alpha')
    writeEntry('system', 'hidden.desktop', 'Type=Application\nName=Hidden\nNoDisplay=true')
    writeEntry('system', 'link.desktop', 'Type=Link\nName=Link\nURL=https://example.org')

    expect(listDesktopApplications().map((a) => a.name)).toEqual(['Alpha', 'Zed'])
  })

  it.skipIf(process.getuid?.() === 0)('goes on past a folder it may not read, and finds the apps in the others', () => {
    writeEntry('system', 'alpha.desktop', 'Type=Application\nName=Alpha')
    const inside = (name: string) => path.join(root, 'system', 'applications', name)
    fs.mkdirSync(inside('kde'))
    fs.writeFileSync(path.join(inside('kde'), 'deep.desktop'), '[Desktop Entry]\nType=Application\nName=Deep\n')
    fs.mkdirSync(inside('wine'), { mode: 0 })
    const names = listDesktopApplications().map((a) => a.name)
    fs.chmodSync(inside('wine'), 0o755)
    expect(names).toEqual(['Alpha', 'Deep'])
  })

  it('lists the apps of the user inside a Flatpak, not those of the runtime', () => {
    sandbox.flatpak = true
    process.env.HOME = root
    writeEntry('system', 'runtime.desktop', 'Type=Application\nName=Runtime')
    writeEntry('.local/share', 'own.desktop', 'Type=Application\nName=Own')
    writeEntry('.local/share/flatpak/exports/share', 'org.x.App.desktop', 'Type=Application\nName=Exported')
    expect(listDesktopApplications().map((a) => a.name)).toEqual(['Exported', 'Own'])
  })

  it('lets the user dir hide a system app with the same id', () => {
    writeEntry('system', 'editor.desktop', 'Type=Application\nName=System Editor\nExec=editor')
    writeEntry('home', 'editor.desktop', 'Type=Application\nName=My Editor\nExec=editor')

    const apps = listDesktopApplications()
    expect(apps).toHaveLength(1)
    expect(apps[0].name).toBe('My Editor')
    expect(apps[0].file).toBe(path.join(root, 'home', 'applications', 'editor.desktop'))
  })
})
