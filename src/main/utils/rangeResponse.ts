import * as fs from 'fs'
import * as path from 'path'

const MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.png': 'image/png',
  '.apng': 'image/apng',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif'
}

const CHUNK = 256 * 1024

export type ByteRange = { start: number; end: number } | 'unsatisfiable' | null

export function parseRange(header: string | null, size: number): ByteRange {
  const match = header && /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match || (!match[1] && !match[2])) return null
  if (!match[1]) {
    const last = Number(match[2])
    if (last === 0 || size === 0) return 'unsatisfiable'
    return { start: Math.max(0, size - last), end: size - 1 }
  }
  const start = Number(match[1])
  if (match[2] && Number(match[2]) < start) return null
  if (start >= size) return 'unsatisfiable'
  return { start, end: match[2] ? Math.min(Number(match[2]), size - 1) : size - 1 }
}

// net.fetch ignores Range on file: URLs, so a <video> could not seek
export async function rangeResponse(filePath: string, rangeHeader: string, cors: Record<string, string>): Promise<Response | null> {
  const handle = await fs.promises.open(filePath, 'r')
  const finish = (): Promise<void> => handle.close().catch(() => undefined)
  const stat = await handle.stat().catch(async (err: unknown) => {
    await finish()
    throw err
  })
  const range = parseRange(rangeHeader, stat.size)
  if (!range) {
    await finish()
    return null
  }
  const headers: Record<string, string> = {
    ...cors,
    'Accept-Ranges': 'bytes',
    'Content-Type': MIME[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream',
    'Last-Modified': stat.mtime.toUTCString()
  }
  if (range === 'unsatisfiable') {
    await finish()
    return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${stat.size}` } })
  }

  const { start, end } = range
  headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`
  headers['Content-Length'] = String(end - start + 1)

  let position = start
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        if (position > end) {
          controller.close()
          await finish()
          return
        }
        const buffer = Buffer.allocUnsafe(Math.min(CHUNK, end - position + 1))
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, position)
        if (bytesRead === 0) {
          controller.close()
          await finish()
          return
        }
        position += bytesRead
        controller.enqueue(new Uint8Array(buffer.buffer, buffer.byteOffset, bytesRead))
      } catch (err) {
        controller.error(err)
        await finish()
      }
    },
    cancel: finish
  })
  return new Response(body, { status: 206, headers })
}
