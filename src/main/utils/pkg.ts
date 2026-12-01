import * as fs from 'fs'

export interface PkgEntry {
  name: string
  offset: number
  size: number
}

export interface PkgIndex {
  entries: PkgEntry[]
  dataStart: number
}

const MAX_ENTRIES = 1_000_000
const MAX_NAME = 4096

export function parsePkgIndex(head: Buffer): PkgIndex | null {
  let at = 0
  const u32 = (): number | null => {
    if (at + 4 > head.length) return null
    const value = head.readUInt32LE(at)
    at += 4
    return value
  }
  const text = (): string | null => {
    const length = u32()
    if (length === null || length > MAX_NAME || at + length > head.length) return null
    const value = head.toString('utf8', at, at + length)
    at += length
    return value
  }

  const version = text()
  if (!version?.startsWith('PKGV')) return null
  const count = u32()
  if (count === null || count > MAX_ENTRIES) return null
  const entries: PkgEntry[] = []
  for (let i = 0; i < count; i++) {
    const name = text()
    const offset = u32()
    const size = u32()
    if (name === null || offset === null || size === null) return null
    entries.push({ name, offset, size })
  }
  return { entries, dataStart: at }
}

// a library can hold thousands of packages on a slow disk: most index tables fit in the first 64 KB, bigger ones are read again larger
const FIRST_HEAD = 64 * 1024
const MAX_HEAD = 4 * 1024 * 1024

async function readIndex(handle: fs.promises.FileHandle, fileSize: number): Promise<PkgIndex | null> {
  for (let chunk = FIRST_HEAD; ; chunk *= 4) {
    const head = Buffer.alloc(Math.min(chunk, fileSize))
    const { bytesRead } = await handle.read(head, 0, head.length, 0)
    const index = parsePkgIndex(head.subarray(0, bytesRead))
    if (index || chunk >= MAX_HEAD || head.length >= fileSize) return index
  }
}

async function withPackage<T>(
  file: string,
  fallback: T,
  read: (handle: fs.promises.FileHandle, fileSize: number, index: PkgIndex) => Promise<T>
): Promise<T> {
  let handle: fs.promises.FileHandle | null = null
  try {
    handle = await fs.promises.open(file, 'r')
    const { size: fileSize } = await handle.stat()
    const index = await readIndex(handle, fileSize)
    return index ? await read(handle, fileSize, index) : fallback
  } catch {
    return fallback
  } finally {
    await handle?.close()
  }
}

async function readEntry(handle: fs.promises.FileHandle, fileSize: number, index: PkgIndex, entry: PkgEntry, maxSize: number): Promise<Buffer | null> {
  if (entry.size > maxSize) return null
  // one entry reaching past the end of the file (a cut download) does not make the others unreadable
  if (index.dataStart + entry.offset + entry.size > fileSize) return null
  const data = Buffer.alloc(entry.size)
  await handle.read(data, 0, entry.size, index.dataStart + entry.offset)
  return data
}

const MAX_ENTRY = 64 * 1024 * 1024

export function readPkgEntry(file: string, wanted: string, maxSize = MAX_ENTRY): Promise<Buffer | null> {
  return withPackage<Buffer | null>(file, null, async (handle, fileSize, index) => {
    const entry = index.entries.find((candidate) => candidate.name === wanted)
    return entry ? readEntry(handle, fileSize, index, entry, maxSize) : null
  })
}

export function readPkgEntries(file: string, wanted: Iterable<string>, maxSize = MAX_ENTRY): Promise<Map<string, Buffer>> {
  return withPackage(file, new Map<string, Buffer>(), async (handle, fileSize, index) => {
    const names = new Set(wanted)
    const found = new Map<string, Buffer>()
    for (const entry of index.entries) {
      if (!names.has(entry.name)) continue
      const data = await readEntry(handle, fileSize, index, entry, maxSize)
      if (data) found.set(entry.name, data)
    }
    return found
  })
}

export function listPkgEntries(file: string): Promise<string[]> {
  return withPackage<string[]>(file, [], async (_handle, _fileSize, index) => index.entries.map((entry) => entry.name))
}
