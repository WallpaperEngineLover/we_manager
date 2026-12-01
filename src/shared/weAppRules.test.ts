import { describe, expect, it } from 'vitest'
import { convertWeAppRules } from './weAppRules'

const resolvers = {
  wallpaperIdFromPath: (path: string) => /\/431960\/(\d+)\//.exec(path)?.[1],
  playlistIdByName: (name: string) => (name === 'Night' ? 'pl-1' : undefined),
  profileIdByName: (name: string) => (name === 'Work' ? 'pr-1' : undefined)
}

describe('convertWeAppRules', () => {
  it('takes over a program that runs with stop and load actions', () => {
    const { rules, skipped } = convertWeAppRules(
      [
        { executable: 'game.exe', condition: 'run', action: 'stop' },
        { executable: 'mpv', condition: '', action: 'loadwallpaper', file: '/x/431960/123/project.json' },
        { executable: 'code', condition: 'run', action: 'loadplaylist', file: 'Night' },
        { executable: 'blender.exe', condition: 'run', action: 'loadprofile', file: 'Work' }
      ],
      resolvers,
      '*'
    )

    expect(skipped).toEqual([])
    expect(rules.map((r) => r.action)).toEqual([
      { type: 'stop' },
      { type: 'wallpaper', wallpaperId: '123' },
      { type: 'playlist', playlistId: 'pl-1' },
      { type: 'profile', profileId: 'pr-1' }
    ])
    expect(rules[0].condition).toEqual({ type: 'process', names: ['game'] })
    expect(rules.every((r) => r.revert && r.enabled && r.screen === '*')).toBe(true)
  })

  it('skips what the manager has no equivalent of', () => {
    const { rules, skipped } = convertWeAppRules(
      [
        { executable: 'a.exe', condition: 'fullscreen', action: 'pause' },
        { executable: 'b.exe', condition: 'playingaudio', action: 'mute' },
        { executable: 'c.exe', condition: 'run', action: 'mute' },
        { executable: 'd.exe', condition: 'run', action: 'loadplaylist', file: 'Unknown' },
        { condition: 'run', action: 'stop' },
        7
      ],
      resolvers,
      '*'
    )

    expect(rules).toEqual([])
    expect(skipped.map((s) => s.reason)).toEqual(['condition', 'condition', 'action', 'missing', 'invalid', 'invalid'])
  })

  it('does nothing for a config without rules', () => {
    expect(convertWeAppRules(null, resolvers, '*')).toEqual({ rules: [], skipped: [] })
  })
})
