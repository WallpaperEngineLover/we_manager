import * as fs from 'fs'
import * as path from 'path'
import { containedPath } from './contained'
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

/** Not there for sure: a file that cannot be read, or a drive that answers with an error, is not gone */
export async function isGone(p: string): Promise<boolean> {
  try {
    await fs.promises.stat(p)
    return false
  } catch (err) {
    return ['ENOENT', 'ENOTDIR'].includes((err as NodeJS.ErrnoException).code ?? '')
  }
}

/** An fstab mount point stays behind as an empty folder while its drive is missing */
export async function looksUnmounted(root: string): Promise<boolean> {
  try {
    for await (const entry of await fs.promises.opendir(root)) if (!entry.name.startsWith('.')) return false
    return true
  } catch {
    return true
  }
}

/** One folder under two paths: a symlink, or the same drive mounted twice */
export async function samePlace(a: string, b: string): Promise<boolean> {
  if (path.resolve(a) === path.resolve(b)) return true
  if ((await isGone(a)) || (await isGone(b))) return false
  const [first, second] = await Promise.all([a, b].map((p) => fs.promises.stat(p, { bigint: true })))
  return first.dev === second.dev && first.ino === second.ino
}

const nextName = (names: string[], wanted: string): string | undefined =>
  names.includes(wanted) ? wanted : names.find((name) => name.toLowerCase() === wanted.toLowerCase())

// project.json names come from Windows, where "Preview.JPG" finds preview.jpg
export async function findIgnoringCase(dir: string, rel: unknown): Promise<string | undefined> {
  const exact = containedPath(dir, rel)
  if (!exact || (await exists(exact))) return exact
  let found = dir
  for (const part of path.relative(dir, exact).split(path.sep)) {
    const name = nextName(await fs.promises.readdir(found).catch(() => []), part)
    if (!name) return undefined
    found = path.join(found, name)
  }
  return found
}

export function findIgnoringCaseSync(dir: string, rel: unknown): string | undefined {
  const exact = containedPath(dir, rel)
  if (!exact || fs.existsSync(exact)) return exact
  let found = dir
  try {
    for (const part of path.relative(dir, exact).split(path.sep)) {
      const name = nextName(fs.readdirSync(found), part)
      if (!name) return undefined
      found = path.join(found, name)
    }
  } catch {
    return undefined
  }
  return found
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

export function isExecutableFile(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK)
    return fs.statSync(file).isFile()
  } catch {
    return false
  }
}
