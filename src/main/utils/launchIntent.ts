import type { EditorCommand } from '@shared/editorCommand'
import { editorCommandFromArgv } from './editorCommandArg'
import { folderFromArgv } from './folderArg'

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

let pending: LaunchIntent | null = null

export function holdLaunchIntent(intent: LaunchIntent | null): void {
  pending = intent
}

export function takeLaunchIntent<K extends LaunchIntent['kind']>(kind: K): Extract<LaunchIntent, { kind: K }> | null {
  if (pending?.kind !== kind) return null
  const intent = pending as Extract<LaunchIntent, { kind: K }>
  pending = null
  return intent
}
