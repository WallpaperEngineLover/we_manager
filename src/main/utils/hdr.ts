import * as fs from 'fs'
import * as path from 'path'
import type { WallpaperMeta } from '@shared/types'
import { findWallpaperVideoFile, probeVideoStream } from './video'
import { readPkgEntry } from './pkg'
import { parseProjectText, readProjectJson } from './projectJson'

async function readSceneJson(localPath: string, sceneFile: string): Promise<unknown> {
  try {
    let raw: Buffer | null | undefined
    try {
      raw = await fs.promises.readFile(path.join(localPath, sceneFile))
    } catch {
      const named = path.join(localPath, sceneFile.replace(/\.json$/i, '') + '.pkg')
      raw = fs.existsSync(named) ? await readPkgEntry(named, sceneFile) : undefined
      raw ??= await readPkgEntry(path.join(localPath, 'scene.pkg'), sceneFile)
    }
    if (!raw) return undefined
    return parseProjectText(raw.toString('utf8')) ?? undefined
  } catch {
    return undefined
  }
}

type ProjectProperties = Record<string, { value?: unknown }>

interface Project {
  type?: string
  file?: string
  dependency?: string
  general?: { properties?: ProjectProperties }
}

const readProject = (localPath: string): Promise<Project | null> => readProjectJson(localPath) as Promise<Project | null>

function generalFlag(general: Record<string, unknown>, key: string, properties: ProjectProperties): boolean {
  const v = general[key]
  if (v && typeof v === 'object') {
    const { user, value } = v as { user?: unknown; value?: unknown }
    const bound = typeof user === 'string' ? properties[user]?.value : undefined
    return !!(bound ?? value)
  }
  return !!v
}

export function sceneUsesHdr(scene: unknown, properties: ProjectProperties): boolean {
  const general = (scene as { general?: Record<string, unknown> } | undefined)?.general ?? {}
  return generalFlag(general, 'bloom', properties) && generalFlag(general, 'hdr', properties)
}

async function videoIsHdr(file: string): Promise<boolean | undefined> {
  try {
    const stdout = await probeVideoStream(file, 'stream=color_transfer', 'csv=p=0')
    if (stdout === undefined) return undefined
    const transfer = stdout.trim().split('\n')[0]?.trim()
    return transfer === 'smpte2084' || transfer === 'arib-std-b67'
  } catch {
    return undefined
  }
}

export function sceneUsesSpatialSound(scene: unknown, properties: ProjectProperties): boolean {
  const objects = (scene as { objects?: unknown } | undefined)?.objects
  if (!Array.isArray(objects)) return false
  return objects.some((o) => {
    if (!o || typeof o !== 'object') return false
    const object = o as Record<string, unknown>
    return Array.isArray(object.sound) && object.sound.length > 0 && generalFlag(object, 'spatialization', properties)
  })
}

export interface WallpaperFeatures {
  hdr?: boolean
  hrtf?: boolean
}

export async function detectFeatures(w: WallpaperMeta): Promise<WallpaperFeatures> {
  if (!w.localPath) return {}
  let dir = w.localPath
  let project = await readProject(dir)
  if (!project) return {}
  let properties = project.general?.properties ?? {}

  if (project.dependency && !project.file) {
    dir = path.join(path.dirname(dir), String(project.dependency))
    const base = await readProject(dir)
    if (!base) return {}
    properties = { ...base.general?.properties, ...properties }
    project = base
  }

  const type = (project.type ?? w.type).toLowerCase()
  if (type === 'scene') {
    const scene = await readSceneJson(dir, project.file ?? 'scene.json')
    if (scene === undefined) return {}
    return { hdr: sceneUsesHdr(scene, properties), hrtf: sceneUsesSpatialSound(scene, properties) }
  }
  if (type === 'video') {
    // a video's own audio doesn't go through OpenAL
    if (w.hdr !== undefined) return { hdr: w.hdr, hrtf: false }
    const video = findWallpaperVideoFile(dir, project.file)
    return { hdr: video ? await videoIsHdr(video) : undefined, hrtf: false }
  }
  return { hdr: false, hrtf: false }
}
