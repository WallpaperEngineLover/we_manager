import { describe, expect, it } from 'vitest'
import { installCommand, pacmanFileArgs } from './packageManager'

describe('installCommand', () => {
  it('builds the plain install line of each family', () => {
    expect(installCommand('debian', ['a', 'b'])).toEqual(['apt-get', 'install', '-y', 'a', 'b'])
    expect(installCommand('fedora', ['a'])).toEqual(['dnf', 'install', '-y', 'a'])
    expect(installCommand('suse', ['a'])).toEqual(['zypper', '--non-interactive', 'install', 'a'])
    expect(installCommand('arch', ['a'])).toEqual(['pacman', '-S', '--noconfirm', '--needed', 'a'])
  })

  it('adds the tolerant flags for the long dependency lists', () => {
    expect(installCommand('fedora', ['a'], { lenient: true })).toEqual(['dnf', 'install', '-y', '--skip-unavailable', 'a'])
    expect(installCommand('suse', ['a'], { lenient: true }))
      .toEqual(['zypper', '--non-interactive', 'install', '--no-recommends', '--force-resolution', 'a'])
    expect(installCommand('debian', ['a'], { lenient: true })).toEqual(['apt-get', 'install', '-y', 'a'])
  })

  it('refreshes the pacman databases only when asked to', () => {
    expect(installCommand('arch', ['a'], { syncDatabase: true })).toEqual(['pacman', '-Sy', '--noconfirm', '--needed', 'a'])
    expect(installCommand('fedora', ['a'], { syncDatabase: true })).toEqual(['dnf', 'install', '-y', 'a'])
  })

  it('has no command for an unknown system', () => {
    expect(installCommand('unknown', ['a'])).toBeUndefined()
  })

  it('installs a package file with pacman', () => {
    expect(pacmanFileArgs('/tmp/x.pkg.tar.zst')).toEqual(['-U', '--noconfirm', '--needed', '/tmp/x.pkg.tar.zst'])
  })
})
