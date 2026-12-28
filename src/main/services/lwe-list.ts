import { parseLweFontList } from './lwe-fonts'
import type {
  LweSceneObject,
  LweProperty,
  LweAudioObject,
  LweSceneEffect,
  LweFontNeed,
  AudioInputDevice
} from '@shared/types'
import { execFileAsync } from '../utils/exec'
import { buildLweEnvVars, findWeAssetsDir, getLweBinaryPath, getLweStatus } from './lwe-binary'
import { supportsFlag } from './lwe-features'

// "  123 - Layer Name (image)"
const OBJECT_LINE_RE = /^\s*(\S+)\s-\s(.*)\s\((image|particle|text|sound|unknown)\)\s*$/

function matchLines(output: string, pattern: RegExp): RegExpMatchArray[] {
  return output.split('\n').map((line) => line.match(pattern)).filter((m) => m !== null)
}

function parseLweObjectList(output: string): LweSceneObject[] {
  return matchLines(output, OBJECT_LINE_RE).map((m) => ({ id: m[1], name: m[2], type: m[3] as LweSceneObject['type'] }))
}

async function runEngine(args: string[], timeout = 15_000): Promise<string> {
  const { stdout } = await execFileAsync('env', [...buildLweEnvVars(), getLweBinaryPath(), ...args], {
    timeout,
    maxBuffer: 5 * 1024 * 1024,
    encoding: 'utf8'
  })
  return stdout
}

function listArgs(flag: string, wallpaperPath: string): string[] {
  const assetsDir = findWeAssetsDir()
  return [flag, ...(assetsDir ? ['--assets-dir', assetsDir] : []), wallpaperPath]
}

async function runLweList<T>(
  wallpaperPath: string,
  flag: string,
  parse: (output: string) => T[],
  label: string,
  checkSupport = true
): Promise<T[]> {
  if (!getLweStatus().installed) throw new Error('linux-wallpaperengine is not installed.')
  // older builds ignore unknown flags and render instead of exiting
  if (checkSupport && !supportsFlag(flag)) return []

  const args = listArgs(flag, wallpaperPath)
  try {
    return parse(await runEngine(args))
  } catch (err) {
    const e = err as Error & { stdout?: string; stderr?: string }
    const msg = (e.stderr || e.stdout || e.message || String(err)).trim().split('\n').slice(0, 3).join('\n')
    throw new Error(`Failed to list ${label}: ${msg}`, { cause: err })
  }
}

export function listLweObjects(wallpaperPath: string): Promise<LweSceneObject[]> {
  return runLweList(wallpaperPath, '--list-objects', parseLweObjectList, 'wallpaper objects')
}

export async function listLweFonts(wallpaperPath: string): Promise<LweFontNeed[]> {
  if (!getLweStatus().installed || !supportsFlag('--list-fonts')) return []
  return parseLweFontList(await runEngine(listArgs('--list-fonts', wallpaperPath)))
}

/** `name<TAB>input|monitor<TAB>description` per line */
export function parseAudioInputList(output: string): AudioInputDevice[] {
  const devices: AudioInputDevice[] = []
  for (const line of output.split('\n')) {
    const [name, kind, ...description] = line.split('\t')
    if (!name || (kind !== 'input' && kind !== 'monitor')) continue
    devices.push({ name, description: description.join('\t'), monitor: kind === 'monitor' })
  }
  return devices
}

export async function listAudioInputs(): Promise<AudioInputDevice[]> {
  if (!getLweStatus().installed || !supportsFlag('--list-audio-inputs')) return []
  return parseAudioInputList(await runEngine(['--list-audio-inputs'], 10_000))
}

// `  42 - Bloom (object=17 objectName="body" group="Lighting")`
const EFFECT_LINE_RE = /^\s*(\S+)\s-\s(.*)\s\(object=(\S+)\sobjectName="(.*)"\sgroup="(.*)"\)\s*$/

function parseLweEffectList(output: string): LweSceneEffect[] {
  return matchLines(output, EFFECT_LINE_RE).map((m) => ({ id: m[1], name: m[2], objectId: m[3], objectName: m[4], group: m[5] }))
}

export function listLweEffects(wallpaperPath: string): Promise<LweSceneEffect[]> {
  return runLweList(wallpaperPath, '--list-effects', parseLweEffectList, 'wallpaper effects')
}

// "  24 - transbig (scale): minvalue=0.9 maxvalue=1.1 frequency=0 smoothing=10"
const AUDIO_OBJECT_LINE_RE =
  /^\s*(\S+)\s-\s(.*)\s\((.+)\):\sminvalue=(\S+)\smaxvalue=(\S+)\sfrequency=(\S+)\ssmoothing=(\S+)\s*$/

function parseLweAudioObjectList(output: string): LweAudioObject[] {
  return matchLines(output, AUDIO_OBJECT_LINE_RE).map((m) => ({
    objectId: m[1],
    objectName: m[2],
    property: m[3],
    minvalue: parseFloat(m[4]),
    maxvalue: parseFloat(m[5]),
    frequency: parseFloat(m[6]),
    smoothing: parseFloat(m[7])
  }))
}

export function listLweAudioObjects(wallpaperPath: string): Promise<LweAudioObject[]> {
  return runLweList(wallpaperPath, '--list-audio-objects', parseLweAudioObjectList, 'audio-reactive objects')
}

// --list-properties output:
//   clock_font - combo
//   	Text: ui_clock_font
//   	Value: impact
//   Values:
//   		segoe ui = ui_clock_font_4
// combo values can contain spaces, split only on " = ", and be empty; names can contain spaces too

const PROPERTY_HEADER_RE =
  /^(\S.*) - (slider|boolean|color|combo|text|scene texture|file|textinput|usershortcut)$/

const PROPERTY_DETAIL_RE = /^\t(Text|Value|Min|Max|Step): (.*)$/

const PROPERTY_COMBO_OPTION_RE = /^\t\t(.*?) = (.*)$/

function parseLweProperties(output: string): LweProperty[] {
  const properties: LweProperty[] = []
  let current: LweProperty | null = null

  for (const line of output.split('\n')) {
    const header = line.match(PROPERTY_HEADER_RE)
    if (header) {
      if (current) properties.push(current)
      const type = header[2] === 'scene texture' ? 'scene-texture' : (header[2] as LweProperty['type'])
      current = { name: header[1], type, value: '' }
      continue
    }
    if (!current) continue

    const comboOption = line.match(PROPERTY_COMBO_OPTION_RE)
    if (comboOption) {
      current.options ??= []
      current.options.push({ value: comboOption[1], label: comboOption[2] })
      continue
    }

    const detail = line.match(PROPERTY_DETAIL_RE)
    if (detail) {
      const [, key, value] = detail
      if (key === 'Text') current.text = value
      else if (key === 'Value') current.value = value
      else if (key === 'Min') current.min = parseFloat(value)
      else if (key === 'Max') current.max = parseFloat(value)
      else if (key === 'Step') current.step = parseFloat(value)
    }
  }
  if (current) properties.push(current)
  return properties
}

export function listLweProperties(wallpaperPath: string): Promise<LweProperty[]> {
  return runLweList(wallpaperPath, '--list-properties', parseLweProperties, 'wallpaper properties', false)
}
