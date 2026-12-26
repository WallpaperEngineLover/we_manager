import * as fs from 'fs'
import * as path from 'path'
import { app } from 'electron'
import type { EditorStatus } from '@shared/types'
import { findLweBinary, findWeAssetsDir } from './lwe-binary'
import { execFileAsync } from '../utils/exec'
import { isFlatpak } from '../utils/flatpak'
import { whichCommand } from '../utils/platform'
import { spawnDetached } from '../utils/spawnDetached'

const EDITOR_BINARY = 'lwe-editor'
const PATH_LOOKUP_TTL_MS = 60_000

let pathLookup: { at: number; found: string | undefined } | null = null

export function forgetEditorLookup(): void {
  pathLookup = null
}

// the tray menu is rebuilt on every playlist change, `which` is a blocking spawn
function editorOnPath(fresh: boolean): string | undefined {
  if (!fresh && pathLookup && Date.now() - pathLookup.at < PATH_LOOKUP_TTL_MS) return pathLookup.found
  pathLookup = { at: Date.now(), found: whichCommand(EDITOR_BINARY) }
  return pathLookup.found
}

function isExecutable(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK)
    return fs.statSync(file).isFile()
  } catch {
    return false
  }
}

export function findEditorBinary(engine = findLweBinary(), fresh = false): string | undefined {
  if (engine) {
    const dirs = new Set([path.dirname(engine)])
    try {
      dirs.add(path.dirname(fs.realpathSync(engine)))
    } catch { /* the engine path itself is the answer then */ }
    for (const dir of dirs) {
      const beside = path.join(dir, EDITOR_BINARY)
      if (isExecutable(beside)) return beside
    }
  }
  if (isFlatpak()) return undefined
  return editorOnPath(fresh)
}

export function getEditorStatus(): EditorStatus {
  const engine = findLweBinary()
  const editor = findEditorBinary(engine, true)
  return { installed: !!editor, ...(editor ? { path: editor } : {}), engineInstalled: !!engine }
}

function ownProgram(): string | undefined {
  if (process.env.APPIMAGE) return process.env.APPIMAGE
  if (isFlatpak()) return fs.existsSync('/app/bin/we-manager') ? '/app/bin/we-manager' : undefined
  return app.isPackaged ? process.execPath : undefined
}

const START_CHECK_MS = 1500

/** Its output is not kept, a pipe would end the editor together with the app. One that cannot be run at all says why again */
async function startProblem(editor: string, code: number | null, signal: NodeJS.Signals | null): Promise<string> {
  if (code === 126 || code === 127) {
    const failed = await execFileAsync(editor, ['--version'], { timeout: 3000 }).then(() => null, (err: Error & { stderr?: string }) => err)
    const reason = failed?.stderr?.trim().split('\n').at(-1) || failed?.message
    if (reason) return reason
  }
  return signal ? `killed by ${signal}` : `exit code ${code}`
}

export function launchEditor(extraArgs: string[] = []): Promise<{ ok: boolean; message?: string }> {
  const editor = findEditorBinary()
  if (!editor) return Promise.resolve({ ok: false, message: 'The wallpaper editor is not installed' })

  const args: string[] = [...extraArgs]
  const engine = findLweBinary()
  if (engine) args.push('--engine', engine)
  const assets = findWeAssetsDir()
  if (assets) args.push('--assets', assets)

  const env = { ...process.env }
  const program = ownProgram()
  if (program && !env.LWE_WE_MANAGER) env.LWE_WE_MANAGER = program
  delete env.ELECTRON_RUN_AS_NODE

  return new Promise((resolve) => {
    const child = spawnDetached(editor, args, { stdio: 'ignore', env })
    const started = setTimeout(() => { resolve({ ok: true }) }, START_CHECK_MS)
    child.once('error', (err) => {
      clearTimeout(started)
      resolve({ ok: false, message: err.message })
    })
    child.once('exit', (code, signal) => {
      clearTimeout(started)
      if (code === 0) resolve({ ok: true })
      else void startProblem(editor, code, signal).then((message) => { resolve({ ok: false, message }) })
    })
    child.unref()
  })
}
