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

const projectFile = (dir: string): string => path.join(dir, 'project.json')

export function readProjectJsonSync(dir: string): ProjectJson | null {
  try {
    return JSON.parse(fs.readFileSync(projectFile(dir), 'utf8')) as ProjectJson
  } catch {
    return null
  }
}

export async function readProjectJson(dir: string): Promise<ProjectJson | null> {
  try {
    return JSON.parse(await fs.promises.readFile(projectFile(dir), 'utf8')) as ProjectJson
  } catch {
    return null
  }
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
