import * as fs from 'fs'
import * as path from 'path'

export async function fsyncPath(p: string): Promise<void> {
  const handle = await fs.promises.open(p, 'r')
  try {
    await handle.sync()
  } finally {
    await handle.close()
  }
}

interface AtomicWriteOptions {
  mode?: number
  tmpSuffix?: string
}

 interface AtomicWriteAsyncOptions extends AtomicWriteOptions {
  /** on by default: the temp file is flushed before the rename and the directory after it, so a crash leaves the old or the new file */
  fsync?: boolean
}

export async function writeFileAtomic(file: string, data: string | Uint8Array, options: AtomicWriteAsyncOptions = {}): Promise<void> {
  const tmp = file + (options.tmpSuffix ?? '.tmp')
  const flush = options.fsync ?? true
  try {
    await fs.promises.writeFile(tmp, data, options.mode === undefined ? undefined : { mode: options.mode })
    if (flush) await fsyncPath(tmp)
    await fs.promises.rename(tmp, file)
    if (flush) await fsyncPath(path.dirname(file)).catch(() => undefined)
  } catch (err) {
    await fs.promises.rm(tmp, { force: true }).catch(() => undefined)
    throw err
  }
}

export function writeFileAtomicSync(file: string, data: string | Uint8Array, options: AtomicWriteOptions = {}): void {
  const tmp = file + (options.tmpSuffix ?? '.tmp')
  try {
    fs.writeFileSync(tmp, data, options.mode === undefined ? undefined : { mode: options.mode })
    fs.renameSync(tmp, file)
  } catch (err) {
    fs.rmSync(tmp, { force: true })
    throw err
  }
}

export function writeJsonAtomic(
  file: string,
  value: unknown,
  options: AtomicWriteAsyncOptions & { indent?: string | number; trailingNewline?: boolean } = {}
): Promise<void> {
  const { indent = 2, trailingNewline = false, ...write } = options
  return writeFileAtomic(file, JSON.stringify(value, null, indent) + (trailingNewline ? '\n' : ''), write)
}
