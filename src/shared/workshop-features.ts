/**
 * The feature tags Wallpaper Engine's own uploader adds to a wallpaper (wallpaperui.exe): Audio responsive, Video Texture and Customizable from project.json, and for a scene HDR, Puppet Warp, 3D,
 * Media Integration and User Shortcut from what the scene holds. "No Animation" is left out: its test looks at engine
 * objects whose meaning was not tied to scene.json keys.
 */

import { parseProjectText, type JsonRecord as Json } from './jsonValues'

export interface WallpaperFiles {
  read(name: string): string | null
  names(): string[]
}

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)

const parse = (text: string | null): Json | null => (text === null ? null : parseProjectText(text))

function userBindings(node: unknown, found: Set<string>): void {
  if (Array.isArray(node)) {
    for (const entry of node) userBindings(entry, found)
    return
  }
  if (!isObject(node)) return
  const user = node.user
  if (typeof user === 'string') found.add(user)
  else if (isObject(user) && typeof user.name === 'string') found.add(user.name)
  for (const value of Object.values(node)) userBindings(value, found)
}

function scriptTexts(node: unknown, out: string[]): void {
  if (Array.isArray(node)) {
    for (const entry of node) scriptTexts(entry, out)
    return
  }
  if (!isObject(node)) return
  for (const [key, value] of Object.entries(node)) {
    if (key === 'script' && typeof value === 'string') out.push(value)
    else scriptTexts(value, out)
  }
}

/** a switch of scene.json, which can be tied to a user property as { user, value } */
export function sceneSwitch(settings: Json, key: string, properties: Record<string, unknown>): boolean {
  const setting = settings[key]
  if (!isObject(setting)) return !!setting
  const property = typeof setting.user === 'string' ? properties[setting.user] : undefined
  return !!((isObject(property) ? property.value : undefined) ?? setting.value)
}

const MEDIA_TEXTURES = ['$mediaThumbnail', '$mediaPreviousThumbnail']

export function featureTagsOf(project: Json | null, files: WallpaperFiles, sceneName: string): string[] {
  if (!project) return []
  const tags: string[] = []
  const general = isObject(project.general) ? project.general : {}
  const type = typeof project.type === 'string' ? project.type.toLowerCase() : ''
  const properties = isObject(general.properties) ? general.properties : {}

  if (general.supportsaudioprocessing === true) tags.push('Audio responsive')
  const videoFlags = general.supportsvideoflags
  if (typeof videoFlags === 'number' && (videoFlags & 1) !== 0) tags.push('Video Texture')

  if (type !== 'scene') {
    if (Object.keys(properties).some((name) => name !== 'schemecolor')) tags.push('Customizable')
    return tags
  }

  const scene = parse(files.read(sceneName))
  if (!scene) return tags
  const sceneGeneral = isObject(scene.general) ? scene.general : {}
  const objects = Array.isArray(scene.objects) ? scene.objects.filter(isObject) : []

  const used = new Set<string>()
  userBindings(scene, used)
  const usedDeclared = Object.keys(properties).filter((name) => used.has(name))
  if (usedDeclared.length > 0) tags.push('Customizable')

  if (sceneSwitch(sceneGeneral, 'bloom', properties) && sceneSwitch(sceneGeneral, 'hdr', properties)) tags.push('HDR')

  const hasPuppet = objects.some((object) => {
    const image = typeof object.image === 'string' ? object.image : ''
    const model = image ? parse(files.read(image)) : null
    return typeof model?.puppet === 'string' && model.puppet !== ''
  })
  if (hasPuppet) tags.push('Puppet Warp')

  const media = files
    .names()
    .filter((name) => name.endsWith('.json'))
    .some((name) => {
      const text = files.read(name)
      return text !== null && MEDIA_TEXTURES.some((texture) => text.includes(texture))
    })
  if (media) tags.push('Media Integration')

  if (objects.some((object) => typeof object.model === 'string')) tags.push('3D')

  const shortcuts = usedDeclared.filter((name) => {
    const property = properties[name]
    return isObject(property) && property.type === 'usershortcut'
  })
  if (shortcuts.length > 0) {
    const scripts: string[] = []
    scriptTexts(scene, scripts)
    if (scripts.some((script) => script.includes('engine.openUserShortcut'))) tags.push('User Shortcut')
  }

  return tags
}
