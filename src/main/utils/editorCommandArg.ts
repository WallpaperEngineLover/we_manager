import type { EditorCommand } from '@shared/editorCommand'
import { plainArgIndex } from './folderArg'

export function editorCommandFromArgv(argv: readonly string[]): EditorCommand | null {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--delete-uploads') return { kind: 'delete-uploads' }
    if (arg === '--choose-upload') return { kind: 'choose-upload' }
    if (arg === '--browse-assets') {
      return { kind: 'browse-assets', assets: argv[plainArgIndex(argv, i)] === 'script' ? 'script' : 'asset' }
    }
  }
  return null
}
