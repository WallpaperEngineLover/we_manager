export type EditorCommand =
  | { kind: 'browse-assets'; assets: 'asset' | 'script' }
  | { kind: 'delete-uploads' }
  | { kind: 'choose-upload' }

export interface EditUploadResult {
  ok: boolean
  status: 'opened' | 'downloading' | 'locked' | 'no-editor' | 'not-yours' | 'failed'
  error?: string
}
