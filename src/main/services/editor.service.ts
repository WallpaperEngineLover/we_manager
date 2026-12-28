import * as fs from 'fs'
import * as path from 'path'
import { app } from 'electron'
import type { EditorStatus } from '@shared/types'
import { findLweBinary, findWeAssetsDir } from './lwe-binary'
import { execFileAsync } from '../utils/exec'
import { isFlatpak } from '../utils/flatpak'
import { findCommand, runningAppImage } from '../utils/platform'
import { isExecutableFile } from '../utils/fsutil'
import { spawnDetached } from '../utils/spawnDetached'

const EDITOR_BINARY = 'lwe-editor'

export function findEditorBinary(engine = findLweBinary()): string | undefined {
  if (engine) {
    const dirs = new Set([path.dirname(engine)])
    try {
      dirs.add(path.dirname(fs.realpathSync(engine)))
    } catch { /* the engine path itself is the answer then */ }
    for (const dir of dirs) {
      const beside = path.join(dir, EDITOR_BINARY)
      if (isExecutableFile(beside)) return beside
    }
  }
  if (isFlatpak()) return undefined
  return findCommand(EDITOR_BINARY)
}

export function getEditorStatus(): EditorStatus {
  const engine = findLweBinary()
  const editor = findEditorBinary(engine)
  return { installed: !!editor, ...(editor ? { path: editor } : {}), engineInstalled: !!engine }
}

function ownProgram(): string | undefined {
  const appImage = runningAppImage()
  if (appImage) return appImage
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
