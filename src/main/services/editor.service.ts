import { spawn } from 'child_process'
import * as fs from 'fs'
import * as path from 'path'
import { app } from 'electron'
import type { EditorStatus } from '@shared/types'
import { findLweBinary, findWeAssetsDir } from './lwe-binary'
import { isFlatpak } from '../utils/flatpak'
import { whichCommand } from '../utils/platform'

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
    const child = spawn(editor, args, { detached: true, stdio: 'ignore', env })
    child.once('error', (err) => resolve({ ok: false, message: err.message }))
    child.once('spawn', () => {
      child.unref()
      resolve({ ok: true })
    })
  })
}
