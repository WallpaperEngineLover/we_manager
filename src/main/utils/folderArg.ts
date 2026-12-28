import * as path from 'path'

// Chromium moves every switch ahead of the plain arguments when the app restarts itself (--ozone-platform=x11), so
// "--apply /a" can come back as "--apply --ozone-platform=x11 /a": then the first plain argument after the flag counts
export const plainArgIndex = (argv: readonly string[], flagAt: number): number =>
  argv.findIndex((arg, i) => i > flagAt && !arg.startsWith('--'))

export function folderFromArgv(flag: string, argv: readonly string[], cwd: string): string | null {
  const withEquals = `${flag}=`
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const value = arg === flag ? argv[plainArgIndex(argv, i)] : arg.startsWith(withEquals) ? arg.slice(withEquals.length) : undefined
    if (value && !value.startsWith('--')) return path.resolve(cwd, value)
  }
  return null
}
