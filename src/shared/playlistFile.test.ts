import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PLAYLIST_SETTINGS,
  addToWeConfig,
  buildOwnFile,
  parsePlaylistFile,
  sunPlace,
  toWePlaylist,
  uniqueTitle
} from './playlistFile'
import { isWeConfig, newWeConfig } from './weConfig'
import type { PlaylistSettings } from './types'

const weFile = (id: string, name = 'scene.pkg') => `S:/steamapps/workshop/content/431960/${id}/${name}`

const weConfig = (playlists: unknown[], extra: Record<string, unknown> = {}) => ({
  '?installdirectory': 'S:/steamapps/common/wallpaper_engine',
  someone: { general: { browser: {}, playlists, ...extra } }
})

const settingsOf = (settings: Record<string, unknown>) =>
  parsePlaylistFile(weConfig([{ name: 'A', items: [], settings }])).playlists[0].settings

describe('uniqueTitle', () => {
  it('numbers a taken name', () => {
    expect(uniqueTitle('Mix', new Set())).toBe('Mix')
    expect(uniqueTitle('Mix', new Set(['Mix', 'Mix (2)']))).toBe('Mix (3)')
  })
})

describe('parsePlaylistFile', () => {
  it('rejects anything else', () => {
    expect(() => parsePlaylistFile(null)).toThrow('unknown')
    expect(() => parsePlaylistFile({ title: 'a project.json' })).toThrow('unknown')
    expect(() => parsePlaylistFile([1])).toThrow('unknown')
  })

  it('reads its own file back', () => {
    const settings: PlaylistSettings = {
      ...DEFAULT_PLAYLIST_SETTINGS,
      mode: 'daytime',
      randomize: true,
      sortBy: 'title',
      transition: 'we-zipper',
      transitionDuration: '1500',
      favoritesOnly: true,
      defaultVolume: 40
    }
    const items = [{ wallpaperId: '1', volume: 3, durationSec: 20, endMinute: 600, title: 'One' }, { wallpaperId: 'local-x' }]
    const parsed = parsePlaylistFile(JSON.parse(JSON.stringify(buildOwnFile([{ title: 'Mine', settings, items }]))))
    expect(parsed.kind).toBe('we-manager')
    expect(parsed.playlists).toEqual([
      { title: 'Mine', settings, items: [{ wallpaperId: '1', volume: 3, durationSec: 20, endMinute: 600 }, { wallpaperId: 'local-x' }] }
    ])
  })

  it('drops values of its own file that make no sense', () => {
    const file = {
      type: 'we-manager-playlists',
      version: 1,
      playlists: [{ settings: { mode: 'x', defaultDurationSec: -5, defaultVolume: 900, transition: 'we-nope' }, items: [{}, { wallpaperId: '1', durationSec: 0 }] }]
    }
    const [playlist] = parsePlaylistFile(file).playlists
    expect(playlist.title).toBe('')
    expect(playlist.settings).toEqual({ ...DEFAULT_PLAYLIST_SETTINGS, defaultDurationSec: 1, defaultVolume: 100 })
    expect(playlist.items).toEqual([{ wallpaperId: '1' }])
  })

  it('refuses a newer version of its own file', () => {
    expect(() => parsePlaylistFile({ type: 'we-manager-playlists', version: 2, playlists: [] })).toThrow('newer')
  })

  it('reads the playlists of a Wallpaper Engine config', () => {
    const parsed = parsePlaylistFile(
      weConfig([
        {
          name: 'Day',
          items: [{ file: weFile('1'), daytimeend: 0.25, preset: 'p' }, weFile('2'), 7],
          settings: { delay: 5, mode: 'daytime', order: 'sorted', videosequence: false }
        }
      ])
    )
    expect(parsed.kind).toBe('wallpaper-engine')
    expect(parsed.playlists[0]).toEqual({
      title: 'Day',
      items: [{ file: weFile('1'), endMinute: 360 }, { file: weFile('2') }],
      settings: { ...DEFAULT_PLAYLIST_SETTINGS, mode: 'daytime', defaultDurationSec: 300 }
    })
  })

  it('maps Wallpaper Engine settings', () => {
    expect(settingsOf({ order: 'random', videosequence: true })).toMatchObject({ randomize: true, finishVideos: true, defaultDurationSec: 3600 })
    expect(settingsOf({ transition: false }).transition).toBe('none')
    expect(settingsOf({ transition: '-2' }).transition).toBe('none')
    expect(settingsOf({ transition: true }).transition).toBe('we-fade')
    expect(settingsOf({ transition: 'random' }).transition).toBe('we-random')
    expect(settingsOf({ transition: '10', transitiontime: 1400 })).toMatchObject({ transition: 'we-zipper', transitionDuration: '1500' })
    expect(settingsOf({ transition: 99 }).transition).toBe('we-boilover')
    expect(settingsOf({}).transition).toBeUndefined()
  })

  it('reads a Wallpaper Engine 2.9 day and night playlist with its place', () => {
    const parsed = parsePlaylistFile(
      weConfig(
        [
          {
            name: 'DN',
            items: [weFile('1'), { file: weFile('2'), tag: 'night' }],
            settings: { mode: 'daynight', daynighttiming: 'logon', daynightsource: 'location', sunrise: 360.5, sunset: -60 }
          }
        ],
        { user: { geolocation: { latitude: 52.5, longitude: 13.4, timestamp: 1 } } }
      )
    )
    expect(parsed.playlists[0].items).toEqual([{ file: weFile('1') }, { file: weFile('2'), night: true }])
    expect(parsed.playlists[0].settings).toMatchObject({
      mode: 'logon',
      dayNight: { source: 'location', sunrise: 360, sunset: 1380, latitude: 52.5, longitude: 13.4 }
    })
    expect(settingsOf({ mode: 'daynight', daynightsource: 'theme' })).toMatchObject({ mode: 'timer', dayNight: { source: 'theme' } })
    expect(parsePlaylistFile(weConfig([{ name: 'N', items: [], settings: { mode: 'daynight', daynighttiming: 'never' } }])).playlists[0].neverChanges).toBe(true)
  })

  it('notes a playlist that never changes in Wallpaper Engine', () => {
    const [playlist] = parsePlaylistFile(weConfig([{ name: 'N', items: [], settings: { mode: 'never' } }])).playlists
    expect(playlist).toMatchObject({ neverChanges: true, settings: { mode: 'timer' } })
  })

  it('collects every profile once per distinct playlist', () => {
    const same = { name: 'A', items: [weFile('1')] }
    const parsed = parsePlaylistFile({
      one: { general: { playlists: [same] } },
      two: { general: { playlists: [same, { name: 'A', items: [weFile('2')] }] } }
    })
    expect(parsed.playlists.map((p) => p.items[0].file)).toEqual([weFile('1'), weFile('2')])
  })

  it('takes a playlist once when the profiles differ only in what is not read', () => {
    const parsed = parsePlaylistFile({
      one: { general: { playlists: [{ name: 'A', items: [weFile('1')], settings: { delay: 5 } }] } },
      two: { general: { playlists: [{ name: 'A', items: [{ file: weFile('1'), preset: 'p' }], settings: { delay: 5, clock: 1 } }] } }
    })
    expect(parsed.playlists).toHaveLength(1)
  })

  it('takes the monitor playlists of a profile that saved none', () => {
    const parsed = parsePlaylistFile({
      saver: { general: { playlists: [{ name: 'Saved', items: [weFile('1')] }] } },
      other: { general: { wallpaperconfig: { selectedwallpapers: { a: { playlist: { name: 'Running', items: [weFile('2')] } } } } } }
    })
    expect(parsed.playlists.map((p) => p.title)).toEqual(['Saved', 'Running'])
  })

  it('falls back to the monitor playlists when none was saved', () => {
    const monitor = { playlist: { name: '', items: [weFile('1')] } }
    const parsed = parsePlaylistFile(weConfig([], { wallpaperconfig: { selectedwallpapers: { a: monitor, b: monitor, c: { file: 'x' } } } }))
    expect(parsed.playlists.map((p) => p.title)).toEqual([''])
  })
})

describe('Wallpaper Engine export', () => {
  const settings: PlaylistSettings = { ...DEFAULT_PLAYLIST_SETTINGS, defaultDurationSec: 90 }

  it('writes what Wallpaper Engine reads', () => {
    expect(toWePlaylist('A', { ...settings, finishVideos: true, transition: 'we-ice' }, [{ file: 'a', endMinute: 100 }])).toEqual({
      name: 'A',
      items: ['a'],
      settings: { delay: 2, mode: 'timer', order: 'sorted', updateonpause: false, videosequence: true, transition: '25', transitiontime: 1000 }
    })
    expect(toWePlaylist('B', { ...settings, mode: 'daytime' }, [{ file: 'a', endMinute: 720 }, { file: 'b' }]).items).toEqual([
      { file: 'a', daytimeend: 0.5 },
      'b'
    ])
  })

  it('writes a day and night playlist with its night items tagged', () => {
    const written = toWePlaylist('DN', { ...settings, mode: 'logon', dayNight: { source: 'theme', sunrise: 360, sunset: 1200 } }, [
      { file: 'a' },
      { file: 'b', night: true }
    ])
    expect(written.items).toEqual(['a', { file: 'b', tag: 'night' }])
    expect(written.settings).toMatchObject({ mode: 'daynight', daynighttiming: 'logon', daynightsource: 'theme', sunrise: 360, sunset: 1200 })
    const times = toWePlaylist('T', { ...settings, dayNight: { source: 'times', sunrise: 1, sunset: 2 } }, []).settings
    expect(times).not.toHaveProperty('daynightsource')
  })

  it('maps every transition of its own onto one Wallpaper Engine has', () => {
    for (const transition of ['fade', 'slide-left', 'slide-right', 'wipe-left', 'wipe-right', 'zoom'] as const) {
      const written = toWePlaylist('A', { ...settings, transition }, []).settings as { transition: string }
      expect(written.transition).toMatch(/^\d+$/)
    }
    expect((toWePlaylist('A', { ...settings, transition: 'we-random' }, []).settings as { transition: string }).transition).toBe('random')
  })

  it('adds to each user profile under a free name and keeps the rest', () => {
    const data = {
      '?installdirectory': 'S:/steamapps/common/wallpaper_engine',
      bare: { general: { user: {} } },
      one: { general: { browser: {}, playlists: [{ name: 'A' }] } },
      two: { general: { browser: {} }, version: 4 }
    }
    expect(addToWeConfig(data, { name: 'A', items: [] })).toBe('A (2)')
    expect(data.one.general.playlists.map((p) => p.name)).toEqual(['A', 'A (2)'])
    expect(data.two).toEqual({ general: { browser: {}, playlists: [{ name: 'A (2)', items: [] }] }, version: 4 })
    expect(data.bare).toEqual({ general: { user: {} } })
  })

  it('takes the place of a playlist that follows the sun along, a profile that has one keeps it', () => {
    const berlin = { latitude: 52.5, longitude: 13.4 }
    const sun: PlaylistSettings = { ...settings, dayNight: { source: 'location', sunrise: 0, sunset: 0, ...berlin } }
    const data = { one: { general: { browser: {}, user: { apprules: [] } } }, two: { general: { browser: {}, user: { geolocation: { latitude: 1, longitude: 2 } } } } }
    addToWeConfig(data, toWePlaylist('A', sun, [{ file: 'a' }]), sunPlace(sun))
    expect(data.one.general.user).toEqual({ apprules: [], geolocation: berlin })
    expect(data.two.general.user).toEqual({ geolocation: { latitude: 1, longitude: 2 } })
    expect(parsePlaylistFile(data).playlists[0].settings.dayNight).toMatchObject({ source: 'location', ...berlin })
    expect(sunPlace({ ...sun, dayNight: { ...sun.dayNight!, source: 'times' } })).toBeNull()
    expect(sunPlace({ ...sun, mode: 'daytime' })).toBeNull()
    expect(sunPlace(settings)).toBeNull()
  })

  it('makes a config that reads back, and finds a profile in an empty one', () => {
    const fresh = newWeConfig()
    addToWeConfig(fresh, toWePlaylist('A', settings, [{ file: 'a' }]))
    expect(isWeConfig(fresh)).toBe(true)
    expect(parsePlaylistFile(fresh).playlists[0].title).toBe('A')

    const empty = { '?installdirectory': 'C:/x' }
    addToWeConfig(empty, { name: 'A' })
    expect(parsePlaylistFile(empty).playlists).toHaveLength(1)
  })

  it('keeps what a profile without settings already holds', () => {
    const data = { '?installdirectory': 'C:/x', '~': { version: 4 } }
    addToWeConfig(data, { name: 'A' })
    expect(data['~']).toMatchObject({ version: 4, general: { playlists: [{ name: 'A' }] } })
  })
})

describe('several user profiles', () => {
  it('reads the playlists of the profile with the app rules first, they find them by name', () => {
    const parsed = parsePlaylistFile({
      a: { general: { playlists: [{ name: 'Night', items: [weFile('1')] }] } },
      b: { general: { user: { apprules: [{}] }, playlists: [{ name: 'Night', items: [weFile('2')] }] } }
    })
    expect(parsed.playlists.map((p) => p.items[0].file)).toEqual([weFile('2'), weFile('1')])
  })
})
