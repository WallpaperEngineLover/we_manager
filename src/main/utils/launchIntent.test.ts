import { beforeEach, describe, expect, it } from 'vitest'
import { holdLaunchIntent, parseLaunchIntent, pullLaunchIntent, rendererTakesIntents, restartArgs, takeLaunchIntent } from './launchIntent'

describe('parseLaunchIntent', () => {
  it('knows nothing of an ordinary start', () => {
    expect(parseLaunchIntent(['app'], '/')).toBeNull()
    expect(parseLaunchIntent(['app', '--minimized'], '/')).toBeNull()
  })

  it('reads both spellings of a folder and resolves it against the working directory', () => {
    expect(parseLaunchIntent(['app', '--apply', '/tmp/wall'], '/home/x')).toEqual({ kind: 'apply', folder: '/tmp/wall' })
    expect(parseLaunchIntent(['app', '--apply=out/wall'], '/home/x')).toEqual({ kind: 'apply', folder: '/home/x/out/wall' })
    expect(parseLaunchIntent(['app', '--minimized', '--apply', 'a'], '/work')).toEqual({ kind: 'apply', folder: '/work/a' })
    expect(parseLaunchIntent(['app', '--publish', '/tmp/wall'], '/home/x')).toEqual({ kind: 'publish', folder: '/tmp/wall' })
    expect(parseLaunchIntent(['app', '--publish=out/wall'], '/home/x')).toEqual({ kind: 'publish', folder: '/home/x/out/wall' })
    expect(parseLaunchIntent(['app', '--minimized', '--publish', 'a'], '/work')).toEqual({ kind: 'publish', folder: '/work/a' })
  })

  it('finds the folder after the switches Chromium moved in front of it on a restart', () => {
    expect(parseLaunchIntent(['app', '--no-sandbox', '--apply', '--ozone-platform=x11', '/tmp/wall'], '/')).toEqual({ kind: 'apply', folder: '/tmp/wall' })
  })

  it('ignores a missing or flag-like folder', () => {
    for (const flag of ['--apply', '--publish']) {
      expect(parseLaunchIntent(['app', flag], '/')).toBeNull()
      expect(parseLaunchIntent(['app', flag, '--minimized'], '/')).toBeNull()
      expect(parseLaunchIntent(['app', `${flag}=`], '/')).toBeNull()
    }
  })

  it('reads an editor command', () => {
    expect(parseLaunchIntent(['app', '--delete-uploads'], '/')).toEqual({ kind: 'editor', command: { kind: 'delete-uploads' } })
    expect(parseLaunchIntent(['app', '--browse-assets', 'script'], '/')).toEqual({ kind: 'editor', command: { kind: 'browse-assets', assets: 'script' } })
  })

  it('lets apply win over publish and publish over an editor command', () => {
    expect(parseLaunchIntent(['app', '--publish', 'p', '--apply', 'a'], '/w')?.kind).toBe('apply')
    expect(parseLaunchIntent(['app', '--choose-upload', '--publish', 'p'], '/w')?.kind).toBe('publish')
  })
})

describe('restartArgs', () => {
  it('leaves out what was only meant for the first start', () => {
    expect(restartArgs(['--minimized', '--no-sandbox'])).toEqual(['--no-sandbox'])
    expect(restartArgs(['.', '--apply', '--ozone-platform=x11', '/a'])).toEqual(['.', '--ozone-platform=x11'])
    expect(restartArgs(['--publish=/a', '--delete-uploads'])).toEqual([])
    expect(restartArgs(['--browse-assets', 'script'])).toEqual([])
  })
})

describe('held launch intent', () => {
  beforeEach(() => { holdLaunchIntent(null) })

  it('is taken once, by its own kind', () => {
    holdLaunchIntent({ kind: 'publish', folder: '/x' })
    expect(takeLaunchIntent('editor')).toBeNull()
    expect(takeLaunchIntent('publish')).toEqual({ kind: 'publish', folder: '/x' })
    expect(takeLaunchIntent('publish')).toBeNull()
  })

  it('keeps one of each kind, and events take over once the renderer asked', () => {
    holdLaunchIntent({ kind: 'apply', folder: '/a' })
    holdLaunchIntent({ kind: 'publish', folder: '/p' })
    expect(rendererTakesIntents()).toBe(false)
    expect(pullLaunchIntent('publish')).toEqual({ kind: 'publish', folder: '/p' })
    expect(rendererTakesIntents()).toBe(true)
    expect(takeLaunchIntent('apply')).toEqual({ kind: 'apply', folder: '/a' })
  })
})
