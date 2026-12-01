import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  execFileAsync: vi.fn<(file: string, args: string[], options?: Record<string, unknown>) => Promise<{ stdout: string; stderr: string }>>(),
  hostCommand: vi.fn<(cmd: string, args?: string[], opts?: { env?: NodeJS.ProcessEnv }) => [string, string[]]>()
}))

vi.mock('../utils/platform', () => ({
  detectDesktopEnv: () => 'gnome',
  isWaylandSession: () => true
}))
vi.mock('../utils/flatpak', () => ({
  hostCommand: h.hostCommand,
  isFlatpak: () => false,
  toHostPath: () => undefined
}))
vi.mock('../utils/exec', () => ({ execFileAsync: h.execFileAsync }))
vi.mock('./lwe.service', () => ({ getLweStatus: () => ({ installed: false }) }))
vi.mock('../i18n', () => ({ t: (key: string) => key }))

import { flatpakInstallCommands, getGnomeExtensionStatus, parseExtensionState, parseStringArray } from './gnome-extension.service'

describe('getGnomeExtensionStatus', () => {
  beforeEach(() => {
    h.execFileAsync.mockReset().mockResolvedValue({ stdout: 'State: ACTIVE\n', stderr: '' })
    h.hostCommand.mockReset().mockImplementation((cmd: string, args: string[] = []) => [cmd, args])
  })

  it('forces English output when querying the extension state', async () => {
    await getGnomeExtensionStatus()

    expect(h.hostCommand).toHaveBeenCalledWith(
      'gnome-extensions',
      ['info', 'linux-wallpaperengine@wallpaperenginelover.github.io'],
      { env: { LC_ALL: 'C' } }
    )
    expect(h.execFileAsync).toHaveBeenCalledWith(
      'gnome-extensions',
      ['info', 'linux-wallpaperengine@wallpaperenginelover.github.io'],
      expect.objectContaining({ env: expect.objectContaining({ LC_ALL: 'C' }) })
    )
  })
})

describe('parseExtensionState', () => {
  it('reads the state line of gnome-extensions info', () => {
    const output = [
      'linux-wallpaperengine@wallpaperenginelover.github.io',
      '  Name: linux-wallpaperengine',
      '  Path: /home/user/.local/share/gnome-shell/extensions/linux-wallpaperengine@wallpaperenginelover.github.io',
      '  Enabled: Yes',
      '  State: ACTIVE'
    ].join('\n')
    expect(parseExtensionState(output)).toBe('ACTIVE')
  })

  it('keeps states made of two words', () => {
    expect(parseExtensionState('  State: OUT OF DATE\n')).toBe('OUT OF DATE')
  })

  it('has nothing for an unknown extension', () => {
    expect(parseExtensionState('Extension “x” doesn\'t exist')).toBeUndefined()
  })
})

describe('parseStringArray', () => {
  it('reads gsettings string arrays', () => {
    expect(parseStringArray("['a@b', 'c@d']")).toEqual(['a@b', 'c@d'])
    expect(parseStringArray('@as []')).toEqual([])
  })
})

describe('flatpakInstallCommands', () => {
  it('copies the Flatpak copy from its host path and enables it', () => {
    const commands = flatpakInstallCommands("/var/lib/flatpak/app/x/files/bin/gnome-shell-extension/it's")
    expect(commands[1]).toBe("cp -r '/var/lib/flatpak/app/x/files/bin/gnome-shell-extension/it'\\''s' ~/.local/share/gnome-shell/extensions/")
    expect(commands[2]).toBe('gnome-extensions enable linux-wallpaperengine@wallpaperenginelover.github.io')
  })
})
