import * as os from 'os'
import * as path from 'path'

export function defaultDataHome(): string {
  return path.join(os.homedir(), '.local', 'share')
}

export function dataHome(env: NodeJS.ProcessEnv = process.env): string {
  const set = env.XDG_DATA_HOME
  return set && path.isAbsolute(set) ? set : defaultDataHome()
}

/** Where desktop entries live, the user's own first */
export function applicationDirs(env: NodeJS.ProcessEnv = process.env): string[] {
  const dataDirs = (env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':').filter(Boolean)
  return [dataHome(env), ...dataDirs].map((dir) => path.join(dir, 'applications'))
}

/** A word of a desktop entry's Exec line: quoted per the spec when needed, a literal % is %% (field codes) */
export function execWord(word: string): string {
  const quoted = /^[\w@%+=:,./-]+$/.test(word) ? word : `"${word.replace(/["`$\\]/g, '\\$&')}"`
  return quoted.replace(/%/g, '%%')
}

export function runtimeDir(): string {
  const set = process.env.XDG_RUNTIME_DIR
  return set && path.isAbsolute(set) ? set : `/run/user/${process.getuid?.() ?? 1000}`
}
