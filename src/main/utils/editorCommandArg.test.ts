import { describe, expect, it } from 'vitest'
import { editorCommandFromArgv } from './editorCommandArg'

describe('editor command line', () => {
  it('knows nothing of an ordinary start', () => {
    expect(editorCommandFromArgv(['we-manager'])).toBeNull()
    expect(editorCommandFromArgv(['we-manager', '--minimized', '--publish', '/x'])).toBeNull()
  })

  it('reads the asset browser, assets unless scripts are asked for', () => {
    expect(editorCommandFromArgv(['we-manager', '--browse-assets'])).toEqual({ kind: 'browse-assets', assets: 'asset' })
    expect(editorCommandFromArgv(['we-manager', '--browse-assets', 'asset'])).toEqual({ kind: 'browse-assets', assets: 'asset' })
    expect(editorCommandFromArgv(['we-manager', '--browse-assets', 'script'])).toEqual({ kind: 'browse-assets', assets: 'script' })
    expect(editorCommandFromArgv(['we-manager', '--browse-assets', '--minimized'])).toEqual({ kind: 'browse-assets', assets: 'asset' })
  })

  it('finds the kind behind a switch Chromium moved in between', () => {
    expect(editorCommandFromArgv(['we-manager', '--browse-assets', '--ozone-platform=x11', 'script'])).toEqual({ kind: 'browse-assets', assets: 'script' })
  })

  it('reads the deletion of uploads', () => {
    expect(editorCommandFromArgv(['we-manager', '--delete-uploads'])).toEqual({ kind: 'delete-uploads' })
  })
})

describe('choose-upload command', () => {
  it('reads the choice among own uploads', () => {
    expect(editorCommandFromArgv(['we-manager', '--choose-upload'])).toEqual({ kind: 'choose-upload' })
  })
})
