// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { uploadOutcome } from './chooseUploadOutcome'

describe('uploadOutcome', () => {
  it('closes the window when the editor opened', () => {
    expect(uploadOutcome({ ok: true, status: 'opened' } as never, 'x')).toEqual({ close: true, note: '', error: '' })
  })

  it('tells a download in progress as a note, every other failure as an error', () => {
    const downloading = uploadOutcome({ ok: false, status: 'downloading' } as never, 'x')
    expect(downloading.close).toBe(false)
    expect(downloading.note).not.toBe('')
    expect(downloading.error).toBe('')
    for (const status of ['locked', 'no-editor', 'failed', 'not-yours']) {
      const outcome = uploadOutcome({ ok: false, status, error: 'boom' } as never, 'x')
      expect(outcome.close).toBe(false)
      expect(outcome.note).toBe('')
      expect(outcome.error).not.toBe('')
    }
  })
})
