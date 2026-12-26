import * as fs from 'fs'
import * as path from 'path'
import { isShaderCache } from './shaderCache'

export async function isDir(p: string): Promise<boolean> {
  try {
    return (await fs.promises.stat(p)).isDirectory()
  } catch {
    return false
  }
}

export function isDirSync(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory()
  } catch {
    return false
  }
}

export function resolveLinks(file: string): string {
  try {
    return fs.realpathSync(file)
  } catch {
    return file
  }
}

export async function exists(p: string): Promise<boolean> {
  try {
    await fs.promises.access(p)
    return true
  } catch {
    return false
  }
}

export async function fileStamp(file: string): Promise<string> {
  const stat = await fs.promises.stat(file).catch(() => null)
  return stat ? `${stat.mtimeMs}:${stat.size}` : ''
}

export interface FileWithSize {
  relPath: string
  size: number
}

 interface WalkOptions {
  skipShaderCache?: boolean
  /** an unreadable folder or file counts as empty instead of failing the walk */
  lenient?: boolean
  /** relative paths with "/" whatever the platform separator is */
  slashes?: boolean
}

export async function listFilesWithSizes(root: string, options: WalkOptions = {}): Promise<FileWithSize[]> {
  const { skipShaderCache = false, lenient = false, slashes = false } = options

  const walk = async (dir: string): Promise<FileWithSize[]> => {
    let entries: fs.Dirent[]
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true })
    } catch (err) {
      if (lenient) return []
      throw err
    }
    const nested = await Promise.all(
      entries.map(async (entry): Promise<FileWithSize[]> => {
        const full = path.join(dir, entry.name)
        const relPath = path.relative(root, full)
        if (entry.isDirectory()) return skipShaderCache && isShaderCache(relPath) ? [] : walk(full)
        if (!entry.isFile()) return []
        try {
          const { size } = await fs.promises.stat(full)
          return [{ relPath: slashes ? relPath.split(path.sep).join('/') : relPath, size }]
        } catch (err) {
          if (lenient) return []
          throw err
        }
      })
    )
    return nested.flat()
  }

  return walk(root)
}
