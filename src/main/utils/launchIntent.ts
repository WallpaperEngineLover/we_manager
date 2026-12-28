import type { EditorCommand } from '@shared/editorCommand'
import { editorCommandFromArgv } from './editorCommandArg'
import { folderFromArgv, plainArgIndex } from './folderArg'

export type LaunchIntent =
  | { kind: 'apply'; folder: string }
  | { kind: 'publish'; folder: string }
  | { kind: 'editor'; command: EditorCommand }

export function parseLaunchIntent(argv: readonly string[], cwd: string): LaunchIntent | null {
  const apply = folderFromArgv('--apply', argv, cwd)
  if (apply) return { kind: 'apply', folder: apply }
  const publish = folderFromArgv('--publish', argv, cwd)
  if (publish) return { kind: 'publish', folder: publish }
  const command = editorCommandFromArgv(argv)
  return command ? { kind: 'editor', command } : null
}

/** The arguments for a restart from the window: not hidden, and nothing that was handed over at the start again */
export function restartArgs(argv: readonly string[]): string[] {
  const args = [...argv]
  for (const flag of ['--apply', '--publish', '--browse-assets']) {
    const at = args.indexOf(flag)
    if (at < 0) continue
    const value = plainArgIndex(args, at)
    if (value >= 0) args.splice(value, 1)
  }
  return args.filter((arg) => !/^--(minimized|delete-uploads|choose-upload|browse-assets|apply|publish)(=|$)/.test(arg))
}

const pending = new Map<LaunchIntent['kind'], LaunchIntent>()
let rendererUp = false

export function holdLaunchIntent(intent: LaunchIntent | null): void {
  if (intent) pending.set(intent.kind, intent)
  else pending.clear()
}

export function takeLaunchIntent<K extends LaunchIntent['kind']>(kind: K): Extract<LaunchIntent, { kind: K }> | null {
  const intent = pending.get(kind) as Extract<LaunchIntent, { kind: K }> | undefined
  pending.delete(kind)
  return intent ?? null
}

/** Asked by the renderer once it is up, from then on it listens for the events */
export function pullLaunchIntent<K extends 'publish' | 'editor'>(kind: K): Extract<LaunchIntent, { kind: K }> | null {
  rendererUp = true
  return takeLaunchIntent(kind)
}

export function rendererTakesIntents(): boolean {
  return rendererUp
}
