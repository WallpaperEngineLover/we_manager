import { spawn, type ChildProcess, type SpawnOptions } from 'child_process'
import * as fs from 'fs'
import * as path from 'path'
import { app } from 'electron'
import { hostCommand, isFlatpak } from './flatpak'
import { appImageFreeEnv } from './platform'

export function bundledScript(name: string): string {
  const candidates = [
    path.join(__dirname, '..', '..', 'src', 'main', 'services', name),
    path.join(process.resourcesPath ?? '', name),
    path.join(__dirname, name)
  ]
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? candidates[0]
}

const copied = new Map<string, string>()

/** For the Flatpak host to run: a copy in userData, which has the same path on both sides (made once per run) */
export function hostScriptCopy(script: string): string {
  const known = copied.get(script)
  if (known) return known
  const copy = path.join(app.getPath('userData'), path.basename(script))
  fs.copyFileSync(script, copy)
  copied.set(script, copy)
  return copy
}

/** The environment to spawn the host's python with: under Flatpak flatpak-spawn gets the app's own, in an AppImage
 * AppRun's library path and preload point into the mount and the host's python must not get them */
export function hostPythonSpawnEnv(): NodeJS.ProcessEnv | undefined {
  if (isFlatpak()) return undefined
  return appImageFreeEnv(process.env, { dropVars: ['LD_PRELOAD'], pathLists: ['LD_LIBRARY_PATH'] })
}

/** A bundled script run by the host's python (the sandbox has no PyGObject) */
export function hostPython(script: string, args: string[], opts: { dieWithApp?: boolean } = {}): [string, string[]] {
  return isFlatpak() ? hostCommand('python3', [hostScriptCopy(script), ...args], opts) : ['python3', [script, ...args]]
}

export function spawnHostPython(
  script: string,
  args: string[],
  options: SpawnOptions & { dieWithApp?: boolean } = {}
): ChildProcess {
  const { dieWithApp, ...spawnOptions } = options
  const [file, fileArgs] = hostPython(script, args, { dieWithApp })
  return spawn(file, fileArgs, { ...spawnOptions, env: hostPythonSpawnEnv() })
}
