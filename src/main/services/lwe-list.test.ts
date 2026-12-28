import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  installed: true,
  assets: null as string | null,
  supports: true,
  exec: vi.fn<(file: string, args: string[], opts: unknown) => Promise<{ stdout: string }>>()
}))

vi.mock('../utils/exec', () => ({ execFileAsync: m.exec }))
vi.mock('./lwe-binary', () => ({
  buildLweEnvVars: () => ['A=1'],
  findWeAssetsDir: () => m.assets,
  getLweBinaryPath: () => '/bin/lwe',
  getLweStatus: () => ({ installed: m.installed })
}))
vi.mock('./lwe-features', () => ({ supportsFlag: () => m.supports }))

const list = await import('./lwe-list')

beforeEach(() => {
  vi.clearAllMocks()
  m.installed = true
  m.assets = null
  m.supports = true
})

describe('listLweObjects', () => {
  it('parses the object lines and ignores the rest', async () => {
    m.exec.mockResolvedValue({ stdout: 'header\n  12 - Big Sun (image)\n  13 - Stars (particle)\nnoise\n  14 - x y (unknown)\n' })
    await expect(list.listLweObjects('/w/1')).resolves.toEqual([
      { id: '12', name: 'Big Sun', type: 'image' },
      { id: '13', name: 'Stars', type: 'particle' },
      { id: '14', name: 'x y', type: 'unknown' }
    ])
    expect(m.exec).toHaveBeenCalledWith('env', ['A=1', '/bin/lwe', '--list-objects', '/w/1'], expect.any(Object))
  })

  it('passes the assets folder when there is one', async () => {
    m.assets = '/assets'
    m.exec.mockResolvedValue({ stdout: '' })
    await list.listLweObjects('/w/1')
    expect(m.exec.mock.calls[0][1]).toEqual(['A=1', '/bin/lwe', '--list-objects', '--assets-dir', '/assets', '/w/1'])
  })

  it('throws when the engine is not installed', async () => {
    m.installed = false
    await expect(list.listLweObjects('/w/1')).rejects.toThrow(/not installed/)
  })

  it('returns nothing for engine builds without the flag', async () => {
    m.supports = false
    await expect(list.listLweObjects('/w/1')).resolves.toEqual([])
    expect(m.exec).not.toHaveBeenCalled()
  })

  it('shows the first lines of the engine error', async () => {
    m.exec.mockRejectedValue(Object.assign(new Error('x'), { stderr: 'a\nb\nc\nd\n' }))
    await expect(list.listLweObjects('/w/1')).rejects.toThrow('Failed to list wallpaper objects: a\nb\nc')
  })
})

describe('other lists', () => {
  it('parses effects', async () => {
    m.exec.mockResolvedValue({ stdout: '  42 - Bloom (object=17 objectName="body" group="Lighting")\n' })
    await expect(list.listLweEffects('/w')).resolves.toEqual([{ id: '42', name: 'Bloom', objectId: '17', objectName: 'body', group: 'Lighting' }])
  })

  it('parses audio reactive objects', async () => {
    m.exec.mockResolvedValue({ stdout: '  24 - transbig (scale): minvalue=0.9 maxvalue=1.1 frequency=0 smoothing=10\n' })
    await expect(list.listLweAudioObjects('/w')).resolves.toEqual([
      { objectId: '24', objectName: 'transbig', property: 'scale', minvalue: 0.9, maxvalue: 1.1, frequency: 0, smoothing: 10 }
    ])
  })

  it('parses properties with details and combo options', async () => {
    m.exec.mockResolvedValue({
      stdout: [
        'speed - slider', '\tText: Speed', '\tValue: 5', '\tMin: 1', '\tMax: 10', '\tStep: 0.5',
        'clock_font - combo', '\tText: Font', '\tValue: impact', 'Values:', '\t\tsegoe ui = ui_4', '\t\ta = b = c',
        'bg - scene texture', 'stray line'
      ].join('\n')
    })
    const props = await list.listLweProperties('/w')
    expect(props[0]).toEqual({ name: 'speed', type: 'slider', value: '5', text: 'Speed', min: 1, max: 10, step: 0.5 })
    expect(props[1].options).toEqual([{ value: 'segoe ui', label: 'ui_4' }, { value: 'a', label: 'b = c' }])
    expect(props[2].type).toBe('scene-texture')
  })

  it('keeps names with spaces apart and options without a value', async () => {
    m.exec.mockResolvedValue({
      stdout: [
        'glare - combo', '\tText: Glare', '\tValue: ', 'Values: ', '\t\t = Off', '\t\tSun = Glare for the sun',
        'Clock Settings - text', '\tText: <h4>Time Settings:</h4>', '\tValue: <h4>Time Settings:</h4>'
      ].join('\n')
    })
    await expect(list.listLweProperties('/w')).resolves.toEqual([
      { name: 'glare', type: 'combo', text: 'Glare', value: '', options: [{ value: '', label: 'Off' }, { value: 'Sun', label: 'Glare for the sun' }] },
      { name: 'Clock Settings', type: 'text', text: '<h4>Time Settings:</h4>', value: '<h4>Time Settings:</h4>' }
    ])
  })

  it('lists the fonts a wallpaper needs, or nothing without support', async () => {
    m.supports = false
    await expect(list.listLweFonts('/w')).resolves.toEqual([])
    m.installed = false
    m.supports = true
    await expect(list.listLweFonts('/w')).resolves.toEqual([])
  })
})

describe('audio inputs', () => {
  it('parses tab separated devices', () => {
    expect(list.parseAudioInputList('mic\tinput\tUSB Mic\nmon\tmonitor\tSpeakers\tHDMI\nbad\tother\tx\n\n')).toEqual([
      { name: 'mic', description: 'USB Mic', monitor: false },
      { name: 'mon', description: 'Speakers\tHDMI', monitor: true }
    ])
  })

  it('asks the engine only when it supports the flag', async () => {
    m.supports = false
    await expect(list.listAudioInputs()).resolves.toEqual([])
    m.supports = true
    m.exec.mockResolvedValue({ stdout: 'mic\tinput\tUSB\n' })
    await expect(list.listAudioInputs()).resolves.toHaveLength(1)
  })
})
