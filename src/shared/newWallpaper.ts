import { IMAGE_EXTENSIONS, VIDEO_EXTENSIONS } from './constants'

const NEW_VIDEO_EXTENSIONS = [...VIDEO_EXTENSIONS, '.wmv']
export const NEW_PREVIEW_EXTENSIONS = [...IMAGE_EXTENSIONS, '.jfif']
const NEW_IMAGE_EXTENSIONS = NEW_PREVIEW_EXTENSIONS.filter((extension) => extension !== '.gif')
export const NEW_SOURCE_EXTENSIONS = [...NEW_VIDEO_EXTENSIONS, ...NEW_IMAGE_EXTENSIONS]

type NewWallpaperKind = 'video' | 'image'

export interface NewWallpaperDraft {
  token: string
  fileName: string
  kind: NewWallpaperKind
  suggestedTitle: string
  size: number
  width?: number
  height?: number
  preview: string | null
  defaultLibrary: string
}

export interface NewWallpaperRequest {
  token: string
  title: string
  description: string
  genres: string[]
  rating: string
  schemeColor: string
  libraryPath: string
}

export type NewWallpaperFields = Omit<NewWallpaperRequest, 'token' | 'libraryPath'>

export type NewWallpaperResult = { ok: true; folder: string } | { ok: false; error: string }

const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf('.')
  return dot > name.lastIndexOf('/') ? name.slice(dot).toLowerCase() : ''
}

export function kindOfFile(name: string): NewWallpaperKind | null {
  const extension = extensionOf(name)
  if (NEW_VIDEO_EXTENSIONS.includes(extension)) return 'video'
  return NEW_IMAGE_EXTENSIONS.includes(extension) ? 'image' : null
}

export function titleFromFileName(fileName: string): string {
  const extension = extensionOf(fileName)
  const stem = extension ? fileName.slice(0, -extension.length) : fileName
  return stem.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim()
}

/** never purely a number, the library would take that for a workshop id */
export function folderNameFor(title: string, stamp: number): string {
  const words = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    // puts kana voicing marks and Hangul back together
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
  const slug = [...words].slice(0, 40).join('').replace(/^-+|-+$/g, '')
  return `${slug || 'wallpaper'}-${stamp.toString(36)}`
}

/** "#336699" as project.json spells colors: three fractions */
export function schemeColorValue(hex: string): string {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (!match) return '0 0 0'
  return match
    .slice(1)
    .map((part) => String(Number((parseInt(part, 16) / 255).toFixed(5))))
    .join(' ')
}

interface ProjectSettings extends NewWallpaperFields {
  type: 'video' | 'scene'
  file: string
  preview: string
}

export function newProjectJson(settings: ProjectSettings): Record<string, unknown> {
  return {
    contentrating: settings.rating,
    description: settings.description,
    file: settings.file,
    general: {
      properties: {
        schemecolor: { order: 0, text: 'ui_browse_properties_scheme_color', type: 'color', value: schemeColorValue(settings.schemeColor) }
      }
    },
    preview: settings.preview,
    tags: settings.genres,
    title: settings.title,
    type: settings.type,
    version: 1
  }
}
