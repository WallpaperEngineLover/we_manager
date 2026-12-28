import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EngineFlags } from '@shared/types'

const h = vi.hoisted(() => ({
  help: '',
  helpFails: false,
  mode: 'per-screen',
  screens: ['DP-1', 'HDMI-A-1'],
  disabled: [] as string[],
  audioScreen: null as string | null,
  ambient: null as number | null,
  sensitivity: 1,
  pauseIgnore: [] as string[],
  puppet: false,
  leds: {
    enabled: false,
    server: '127.0.0.1:6742',
    brightness: 100,
    boost: true,
    reduceFps: false,
    scene: true,
    video: true,
    sourceMonitor: '',
    devices: {} as Record<string, string>
  }
}))

vi.mock('electron', () => ({ app: { getPath: () => '/tmp' } }))
vi.mock('child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('child_process')>()),
  execFileSync: () => {
    if (h.helpFails) throw new Error('spawnSync env ETIMEDOUT')
    return h.help
  }
}))
vi.mock('../utils/platform', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/platform')>()),
  getScreenGeometry: () => '1920x0x2560x1440',
  getConnectedScreens: () => h.screens,
  getMirroredScreens: () => []
}))
vi.mock('./config.service', () => ({
  getConfiguredWorkshopPath: () => null,
  getLweRepoUrl: () => null,
  getLweRepoBranch: () => null,
  getLweCmakeArgs: () => null,
  getAudioScreen: () => h.audioScreen,
  getAmbientVolume: () => h.ambient,
  getEngineLeds: () => (h.leds.enabled ? h.leds : null),
  getFullscreenPauseIgnore: () => h.pauseIgnore,
  getDefaultAudioSensitivity: () => h.sensitivity,
  getDisablePuppetAnimation: () => h.puppet,
  getScriptLimits: () => false,
  getFreshProcessOnPathChange: () => false,
  getLoader: () => ({ textures: true, shaders: true, threads: 0 }),
  getDisabledScreens: () => h.disabled,
  getDisplayMode: () => h.mode
}))

const { buildLweArgs } = await import('./lwe-args')
const { resetLweDetection, supports } = await import('./lwe-features')

const ALL_FLAGS = [
  '--image-filter', '--window-background', '--window-normal', '--screen-slot', '--screen-span', '--leds-server',
  '--leds-no-scene', '--leds-skip-device', '--fullscreen-pause-ignore-appid', '--alignment-position', '--clamp', '--expand-canvas',
  '--repair-assets', '--video-segments', '--video-start', '--list-objects', '--list-effects', '--list-audio-objects',
  '--sound-volume', '--disable-animations', '--hwdec', '--hrtf', '--transition', '--we-glass-shatter', 'we-glass-shatter',
  '--post-processing', '--volumetrics', '--shadows', '--msaa', '--ssaa', '--web-frames', '--frame-limiter',
  '--audio-input', '--resolution', '--render-scale', '--no-lock-pause', '--allow-parallax-overflow', '--no-shader-cache',
  '--effect-bounds', '--fps-battery', '--idle-pause', '--pause-on-battery', '--layer', '--hdr', '--silent'
].join('\n')

const busyFlags: EngineFlags = {
  disableParticles: true,
  disableMouse: true,
  noAudioProcessing: true,
  fullscreenPause: 'off',
  automute: true,
  silent: true,
  hdr: true,
  postProcessing: 'ultra',
  msaa: 'x4',
  hwdec: 'vaapi',
  hrtf: 'on',
  transition: 'we-glass-shatter',
  transitionDuration: '1500',
  resolution: 'half',
  batteryFps: '15',
  idlePause: '5',
  disableAnimations: true
}

const busyOptions = {
  screen: 'DP-1',
  fps: 45,
  volume: 30,
  scalingMode: 'fill',
  zoom: 1.2,
  offsetX: 5,
  alignment: { position: 4, x: 10, y: 20, zoom: 110 },
  clampMode: 'repeat' as const,
  disableParallax: true,
  expandCanvas: true,
  repairAssets: true,
  cornerColor: 'ff00ff',
  speed: 1.5,
  videoSegments: [{ start: 1, end: 5 }, { start: 8 }],
  disabledObjects: ['1', '2'],
  enabledObjects: ['3'],
  disabledEffects: ['4'],
  enabledEffects: ['5', '6'],
  propertyOverrides: { color: '1 0 0', speed: '3' },
  audioSensitivity: { '7': 2, '8': 0.5 },
  soundVolume: { '9': 40 },
  customArgs: `--render-debug "skip effect" --x`,
  engineFlags: busyFlags,
  imageAdjustments: { filter: 'sepia', brightness: 60 }
} satisfies Parameters<typeof buildLweArgs>[1]

beforeEach(() => {
  h.help = ALL_FLAGS
  h.helpFails = false
  h.mode = 'per-screen'
  h.screens = ['DP-1', 'HDMI-A-1']
  h.disabled = []
  h.audioScreen = null
  h.ambient = null
  h.sensitivity = 1
  h.pauseIgnore = []
  h.puppet = false
  h.leds = { ...h.leds, enabled: false, sourceMonitor: '', boost: true, reduceFps: false, scene: true, video: true, devices: {} }
  resetLweDetection()
})

describe('what the engine supports', () => {
  afterEach(() => { vi.useRealTimers() })

  it('is asked again a while after a --help that failed, an answer is kept', () => {
    vi.useFakeTimers()
    h.helpFails = true
    expect(supports('imageFilter')).toBe(false)
    h.helpFails = false
    expect(supports('imageFilter')).toBe(false)
    vi.advanceTimersByTime(60_000)
    expect(supports('imageFilter')).toBe(true)
    h.helpFails = true
    vi.advanceTimersByTime(600_000)
    expect(supports('imageFilter')).toBe(true)
  })
})

describe('buildLweArgs golden output', () => {
  it('writes everything for an engine that lists every flag', () => {
    h.audioScreen = 'DP-1'
    h.ambient = 40
    h.sensitivity = 1.5
    h.pauseIgnore = ['a.b', 'c.d']
    h.puppet = true
    expect(buildLweArgs('/w/scene', busyOptions)).toMatchInlineSnapshot(`
      [
        "--image-filter",
        "sepia",
        "--brightness",
        "60",
        "--screen-root",
        "DP-1",
        "--fps",
        "45",
        "--volume",
        "30",
        "--audio-screen",
        "DP-1",
        "--ambient-volume",
        "40",
        "--fullscreen-pause-ignore-appid",
        "a.b",
        "--fullscreen-pause-ignore-appid",
        "c.d",
        "--render-debug",
        "no-puppet-animation",
        "--disable-animations",
        "--silent",
        "--hdr",
        "--post-processing",
        "ultra",
        "--msaa",
        "x4",
        "--hwdec",
        "vaapi",
        "--hrtf",
        "on",
        "--transition",
        "we-glass-shatter",
        "--resolution",
        "half",
        "--fps-battery",
        "15",
        "--idle-pause",
        "5",
        "--scaling",
        "fill",
        "--zoom",
        "1.2",
        "--offset",
        "5,0",
        "--alignment-position",
        "4",
        "--alignment-x",
        "10",
        "--alignment-y",
        "20",
        "--alignment-zoom",
        "110",
        "--clamp",
        "repeat",
        "--disable-parallax",
        "--expand-canvas",
        "--repair-assets",
        "--corner-color",
        "ff00ff",
        "--speed",
        "1.5",
        "--video-segments",
        "1-5,8-",
        "--disable-object",
        "1",
        "--disable-object",
        "2",
        "--enable-object",
        "3",
        "--disable-effect",
        "4",
        "--enable-effect",
        "5",
        "--enable-effect",
        "6",
        "--set-property",
        "color=1 0 0",
        "--set-property",
        "speed=3",
        "--audio-sensitivity",
        "*=1.5",
        "--audio-sensitivity",
        "7=2",
        "--audio-sensitivity",
        "8=0.5",
        "--sound-volume",
        "9=40",
        "--render-debug",
        "skip effect",
        "--x",
        "/w/scene",
      ]
    `)
  })

  it('leaves out what an older engine does not list', () => {
    h.help = '--screen-root'
    h.audioScreen = 'DP-1'
    h.ambient = 40
    h.sensitivity = 1.5
    h.pauseIgnore = ['a.b']
    h.puppet = true
    expect(buildLweArgs('/w/scene', busyOptions)).toMatchInlineSnapshot(`
      [
        "--screen-root",
        "DP-1",
        "--fps",
        "45",
        "--volume",
        "30",
        "--audio-screen",
        "DP-1",
        "--ambient-volume",
        "40",
        "--render-debug",
        "no-puppet-animation",
        "--scaling",
        "fill",
        "--zoom",
        "1.2",
        "--offset",
        "5,0",
        "--disable-parallax",
        "--corner-color",
        "ff00ff",
        "--speed",
        "1.5",
        "--set-property",
        "color=1 0 0",
        "--set-property",
        "speed=3",
        "--render-debug",
        "skip effect",
        "--x",
        "/w/scene",
      ]
    `)
  })

  it('has nothing but the screens and the path for empty options', () => {
    expect(buildLweArgs('/w/scene', {})).toMatchInlineSnapshot(`
      [
        "--screen-root",
        "DP-1",
        "--screen-root",
        "HDMI-A-1",
        "/w/scene",
      ]
    `)
    h.help = ''
    expect(buildLweArgs('/w/scene', {})).toMatchInlineSnapshot(`
      [
        "--screen-root",
        "DP-1",
        "--screen-root",
        "HDMI-A-1",
        "/w/scene",
      ]
    `)
  })

  it('falls back to --video-start for engines without --video-segments', () => {
    h.help = '--video-start'
    expect(buildLweArgs('/w/v', { videoSegments: [{ start: 3, end: 9 }] })).toMatchInlineSnapshot(`
      [
        "--screen-root",
        "DP-1",
        "--screen-root",
        "HDMI-A-1",
        "--video-start",
        "3",
        "--video-end",
        "9",
        "/w/v",
      ]
    `)
    expect(buildLweArgs('/w/v', { videoSegments: [{ start: 3 }] })).toMatchInlineSnapshot(`
      [
        "--screen-root",
        "DP-1",
        "--screen-root",
        "HDMI-A-1",
        "--video-start",
        "3",
        "/w/v",
      ]
    `)
    expect(buildLweArgs('/w/v', { videoSegments: [{ start: 3 }, { start: 5 }] })).toMatchInlineSnapshot(`
      [
        "--screen-root",
        "DP-1",
        "--screen-root",
        "HDMI-A-1",
        "/w/v",
      ]
    `)
  })

  it('does not pass the default clamp mode and sends sound volumes only when listed', () => {
    expect(buildLweArgs('/w/s', { clampMode: 'border', soundVolume: { '1': 5 } })).toMatchInlineSnapshot(`
      [
        "--screen-root",
        "DP-1",
        "--screen-root",
        "HDMI-A-1",
        "--sound-volume",
        "1=5",
        "/w/s",
      ]
    `)
    h.help = '--clamp'
    expect(buildLweArgs('/w/s', { clampMode: 'clamp', soundVolume: { '1': 5 } })).toMatchInlineSnapshot(`
      [
        "--screen-root",
        "DP-1",
        "--screen-root",
        "HDMI-A-1",
        "--clamp",
        "clamp",
        "--sound-volume",
        "1=5",
        "/w/s",
      ]
    `)
  })

  it('writes a window with the right style flags', () => {
    expect(buildLweArgs('/w/s', { engineFlags: { windowed: true } })).toMatchInlineSnapshot(`
      [
        "--window",
        "1920x0x2560x1440",
        "--window-normal",
        "/w/s",
      ]
    `)
    expect(buildLweArgs('/w/s', { engineFlags: { windowBackground: true } })).toMatchInlineSnapshot(`
      [
        "--window",
        "1920x0x2560x1440",
        "--window-background",
        "/w/s",
      ]
    `)
    h.help = ''
    expect(buildLweArgs('/w/s', { engineFlags: { windowed: true } })).toMatchInlineSnapshot(`
      [
        "--window",
        "1920x0x2560x1440",
        "--window-normal",
        "/w/s",
      ]
    `)
    h.help = ALL_FLAGS
    expect(
      buildLweArgs('/w/s', { engineFlags: { windowBackground: true } }, { window: '0x0x640x360', screenshotPath: '/tmp/s.png', delayFrames: 120 })
    ).toMatchInlineSnapshot(`
      [
        "--window",
        "0x0x640x360",
        "--screenshot",
        "/tmp/s.png",
        "--screenshot-delay",
        "120",
        "/w/s",
      ]
    `)
  })

  it('writes split screens, span groups and all-screen modes', () => {
    expect(
      buildLweArgs('/w/a', {
        screen: 'DP-1',
        split: {
          layout: 'columns' as never,
          slots: [
            { path: '/w/a', scalingMode: 'fit', zoom: 2, offsetX: 1, cornerColor: '112233', imageAdjustments: { filter: 'none', brightness: 70 } },
            { path: '/w/b', offsetY: 4 }
          ]
        }
      })
    ).toMatchInlineSnapshot(`
      [
        "--screen-slot",
        "DP-1",
        "--bg",
        "/w/a",
        "--scaling",
        "fit",
        "--zoom",
        "2",
        "--offset",
        "1,0",
        "--corner-color",
        "112233",
        "--image-filter",
        "none",
        "--brightness",
        "70",
        "--screen-slot",
        "DP-1",
        "--bg",
        "/w/b",
        "--offset",
        "0,4",
        "--split-layout",
        "columns",
        "/w/a",
      ]
    `)
    expect(buildLweArgs('/w/a', { screen: 'DP-1', span: ['DP-1', 'HDMI-A-1'] })).toMatchInlineSnapshot(`
      [
        "--screen-span",
        "DP-1,HDMI-A-1",
        "/w/a",
      ]
    `)
    h.mode = 'span'
    expect(buildLweArgs('/w/a', {})).toMatchInlineSnapshot(`
      [
        "--screen-span",
        "DP-1,HDMI-A-1",
        "/w/a",
      ]
    `)
    h.disabled = ['HDMI-A-1']
    expect(buildLweArgs('/w/a', { screen: '*' })).toMatchInlineSnapshot(`
      [
        "--screen-root",
        "DP-1",
        "/w/a",
      ]
    `)
  })

  it('writes the led options by what the engine lists', () => {
    h.leds = { ...h.leds, enabled: true, server: 'bad server!', brightness: 80, boost: false, reduceFps: true, scene: false, video: false, sourceMonitor: ' alsa_output ' }
    expect(buildLweArgs('/w/a', {})).toMatchInlineSnapshot(`
      [
        "--screen-root",
        "DP-1",
        "--screen-root",
        "HDMI-A-1",
        "--leds-server",
        "127.0.0.1:6742",
        "--leds-brightness",
        "80",
        "--leds-no-boost",
        "--leds-reduce-fps",
        "--leds-no-scene",
        "--leds-no-video",
        "--leds-monitor",
        "alsa_output",
        "/w/a",
      ]
    `)
    h.help = '--leds-server'
    expect(buildLweArgs('/w/a', {})).toMatchInlineSnapshot(`
      [
        "--screen-root",
        "DP-1",
        "--screen-root",
        "HDMI-A-1",
        "--leds-server",
        "127.0.0.1:6742",
        "--leds-brightness",
        "80",
        "--leds-no-boost",
        "--leds-reduce-fps",
        "--leds-no-scene",
        "--leds-no-video",
        "--leds-monitor",
        "alsa_output",
        "/w/a",
      ]
    `)
    h.leds = { ...h.leds, server: 'host:70000' }
    expect(buildLweArgs('/w/a', {})).toEqual(expect.arrayContaining(['127.0.0.1:6742']))
    h.leds = { ...h.leds, server: ' led.local:6743 ' }
    expect(buildLweArgs('/w/a', {})).toEqual(expect.arrayContaining(['led.local:6743']))
  })

  it('centers a freely placed wallpaper where the engine has no alignment values', () => {
    const scaling = () => buildLweArgs('/w/a', { scalingMode: 'free' }).join(' ')
    expect(scaling()).toContain('--scaling free')
    h.help = '--scaling'
    resetLweDetection()
    expect(scaling()).toContain('--scaling center')
  })

  it('gives a split slot the alignment of its wallpaper, but only to an engine that knows it', () => {
    const slots = [{ path: '/w/a', scalingMode: 'free', alignment: { position: 50, x: 0, y: 50, zoom: 150 } }, { path: '/w/b' }]
    const args = () => buildLweArgs('/w/a', { screen: 'DP-1', split: { layout: 'aspect', slots } }).join(' ')
    expect(args()).toContain('--bg /w/a --scaling free --alignment-position 50 --alignment-x 0 --alignment-y 50 --alignment-zoom 150 --screen-slot DP-1 --bg /w/b')
    h.help = '--scaling'
    resetLweDetection()
    expect(args()).not.toContain('--alignment')
  })

  it('swaps an unsupported transition for fade', () => {
    h.help = '--transition'
    expect(buildLweArgs('/w/a', { engineFlags: { transition: 'we-glass-shatter' } })).toMatchInlineSnapshot(`
      [
        "--screen-root",
        "DP-1",
        "--screen-root",
        "HDMI-A-1",
        "--transition",
        "fade",
        "/w/a",
      ]
    `)
  })
})

describe('LED devices', () => {
  it('names the devices that are off or left alone', () => {
    h.leds = { ...h.leds, enabled: true, devices: { 'Logitech G733': 'off', 'Mouse, left': 'skip' } }
    const args = buildLweArgs('/w/scene', {})
    expect(args.slice(args.indexOf('--leds-off-device'), args.indexOf('--leds-off-device') + 4)).toEqual([
      '--leds-off-device', 'Logitech G733', '--leds-skip-device', 'Mouse, left'
    ])
  })
})
