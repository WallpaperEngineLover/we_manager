import * as path from 'path'

export function folderFromArgv(flag: string, argv: readonly string[], cwd: string): string | null {
  const withEquals = `${flag}=`
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const value = arg === flag ? argv[i + 1] : arg.startsWith(withEquals) ? arg.slice(withEquals.length) : undefined
    if (value && !value.startsWith('--')) return path.resolve(cwd, value)
  }
  return null
}
