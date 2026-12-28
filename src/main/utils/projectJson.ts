import * as fs from 'fs'
import * as path from 'path'
import { asList, parseProjectText } from '@shared/jsonValues'

export { parseProjectText }

export interface ProjectJson {
  title?: string
  type?: string
  file?: string
  tags?: string[]
  description?: string
  preview?: string
  contentrating?: string
  workshopid?: string
  dependency?: string | number
}

const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : undefined)

// authors edit these files by hand, one with a value of another type must not fail a whole scan
function readable(raw: string): ProjectJson | null {
  const pj = parseProjectText(raw)
  if (!pj) return null
  const { title, type, file, tags, description, preview, contentrating } = pj
  return {
    ...pj,
    title: text(title),
    type: text(type),
    file: text(file),
    tags: tags == null ? undefined : (typeof tags === 'string' ? [tags] : asList(tags)).filter((tag) => typeof tag === 'string'),
    description: text(description),
    preview: text(preview),
    contentrating: text(contentrating)
  }
}

export function presetDependency(pj: { dependency?: unknown }): string | null {
  const id = pj.dependency == null ? '' : String(pj.dependency)
  return /^\d+$/.test(id) ? id : null
}

// the engine takes the wallpaper a preset builds on from the folder beside it
export function presetBaseDir(dir: string, project: { dependency?: unknown }): string | null {
  const id = presetDependency(project)
  return id && path.join(path.dirname(path.resolve(dir)), id)
}

const projectFile = (dir: string): string => path.join(dir, 'project.json')

export function readProjectJsonSync(dir: string): ProjectJson | null {
  try {
    return readable(fs.readFileSync(projectFile(dir), 'utf8'))
  } catch {
    return null
  }
}

/** A missing drive keeps its library entry, and launching it would mark a healthy wallpaper as crashed */
export function wallpaperIsOnDisk(localPath: string): boolean {
  try {
    return fs.statSync(localPath).isFile() || fs.existsSync(projectFile(localPath))
  } catch {
    return false
  }
}

export async function readProjectJson(dir: string): Promise<ProjectJson | null> {
  try {
    return readable(await fs.promises.readFile(projectFile(dir), 'utf8'))
  } catch {
    return null
  }
}

export async function readStrictJson(file: string): Promise<unknown> {
  return JSON.parse((await fs.promises.readFile(file, 'utf8')).replace(/^\uFEFF/, ''))
}
