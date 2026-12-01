import * as os from 'os'
import * as path from 'path'

export function defaultDataHome(): string {
  return path.join(os.homedir(), '.local', 'share')
}

export function dataHome(): string {
  const set = process.env.XDG_DATA_HOME
  return set && path.isAbsolute(set) ? set : defaultDataHome()
}

export function runtimeDir(): string {
  const set = process.env.XDG_RUNTIME_DIR
  return set && path.isAbsolute(set) ? set : `/run/user/${process.getuid?.() ?? 1000}`
}
