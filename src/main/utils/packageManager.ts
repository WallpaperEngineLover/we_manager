import type { LinuxDistro } from '@shared/types'

export type KnownDistro = Exclude<LinuxDistro, 'unknown'>

interface InstallOptions {
  /** for the long -devel lists: skip what the repositories lack, no recommended extras, resolve conflicts */
  lenient?: boolean
  /** pacman: a fresh install has no sync databases and every package would be "target not found" */
  syncDatabase?: boolean
}

interface PackageManager {
  bin: string
  installArgs(packages: string[], options: InstallOptions): string[]
}

export const PACKAGE_MANAGERS = {
  debian: {
    bin: 'apt-get',
    installArgs: (packages) => ['install', '-y', ...packages]
  },
  fedora: {
    bin: 'dnf',
    installArgs: (packages, { lenient }) => ['install', '-y', ...(lenient ? ['--skip-unavailable'] : []), ...packages]
  },
  suse: {
    bin: 'zypper',
    // --force-resolution: the minimal images ship busybox-diffutils, which conflicts with what -devel packages pull in
    installArgs: (packages, { lenient }) =>
      ['--non-interactive', 'install', ...(lenient ? ['--no-recommends', '--force-resolution'] : []), ...packages]
  },
  arch: {
    bin: 'pacman',
    installArgs: (packages, { syncDatabase }) => [syncDatabase ? '-Sy' : '-S', '--noconfirm', '--needed', ...packages]
  }
} satisfies Record<KnownDistro, PackageManager>

/** no --needed: a package rebuilt against a new soname keeps its version and must still replace the installed one */
export function pacmanFileArgs(file: string): string[] {
  return ['-U', '--noconfirm', file]
}

export function installCommand(distro: LinuxDistro, packages: string[], options: InstallOptions = {}): string[] | undefined {
  if (distro === 'unknown') return undefined
  const manager = PACKAGE_MANAGERS[distro]
  return [manager.bin, ...manager.installArgs(packages, options)]
}
