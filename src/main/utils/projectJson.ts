import * as fs from 'fs'
import * as path from 'path'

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
    return parseProjectText(fs.readFileSync(projectFile(dir), 'utf8'))
  } catch {
    return null
  }
}

export async function readProjectJson(dir: string): Promise<ProjectJson | null> {
  try {
    return parseProjectText(await fs.promises.readFile(projectFile(dir), 'utf8'))
  } catch {
    return null
  }
}

export async function readStrictJson(file: string): Promise<unknown> {
  return JSON.parse((await fs.promises.readFile(file, 'utf8')).replace(/^\uFEFF/, ''))
}

/** project.json as the editors write it: a BOM and trailing commas happen */
export function parseProjectText(raw: string): Record<string, unknown> | null {
  const text = raw.replace(/^\uFEFF/, '')
  for (const candidate of [text, text.replace(/,(\s*[}\]])/g, '$1')]) {
    try {
      const parsed: unknown = JSON.parse(candidate)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>
    } catch {
    }
  }
  return null
}
