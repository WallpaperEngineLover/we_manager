import { execFile, type ChildProcess } from 'child_process'
import * as fs from 'fs'
import * as path from 'path'
import { type FrameColor, parseFrameColor } from '@shared/video-tools'
import { getFfmpegDir } from '../utils/ffmpegDir'
import { getDataPath } from '../utils/paths'
import { hostCommand, isFlatpak, isHostCommandAvailable } from '../utils/flatpak'
import { isCommandAvailable } from '../utils/platform'

export interface HelperOwner {
  helpers: Set<ChildProcess>
}

export type Source = 'system' | 'downloaded'

 type Tool = 'ffmpeg' | 'ffprobe'

function downloadedBinary(tool: Tool): string {
  return path.join(getFfmpegDir(), tool)
}

function systemHas(tool: Tool): boolean {
  return isFlatpak() ? isHostCommandAvailable(tool) : isCommandAvailable(tool)
}

export function hasSource(source: Source): boolean {
  return source === 'downloaded' ? fs.existsSync(downloadedBinary('ffmpeg')) : systemHas('ffmpeg')
}

export function command(source: Source, tool: Tool, args: string[], lowPriority = false): [string, string[]] {
  const program = source === 'downloaded' ? downloadedBinary(tool) : tool
  const argv = lowPriority ? ['nice', '-n', '10', program, ...args] : [program, ...args]
  return source === 'downloaded' ? [argv[0], argv.slice(1)] : hostCommand(argv[0], argv.slice(1), { dieWithApp: true })
}

export function run(source: Source, tool: Tool, args: string[], timeout: number, owner?: HelperOwner): Promise<string> {
  const [file, fileArgs] = command(source, tool, args)
  return new Promise((resolve, reject) => {
    const child = execFile(
      file,
      fileArgs,
      { timeout, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
      (err, stdout) => {
        owner?.helpers.delete(child)
        if (err) reject(err)
        else resolve(stdout)
      }
    )
    owner?.helpers.add(child)
  })
}

export function renderDevices(): string[] {
  try {
    return fs
      .readdirSync('/dev/dri')
      .filter((n) => n.startsWith('renderD'))
      .sort()
      .map((n) => `/dev/dri/${n}`)
  } catch {
    return []
  }
}

/** average colour of one frame, scaled down so the whole picture counts and bit depth does not matter */
export async function frameColor(
  source: Source,
  input: string[],
  at = 0,
  filters: string[] = [],
  owner?: HelperOwner
): Promise<FrameColor | null> {
  const vf = [...filters, 'format=yuv420p', 'scale=16:16:flags=area', 'signalstats', 'metadata=print:file=-'].join(',')
  const out = await run(
    source,
    'ffmpeg',
    ['-hide_banner', '-nostdin', '-loglevel', 'error', ...(at > 0 ? ['-ss', String(at)] : []), ...input, '-vf', vf, '-frames:v', '1', '-an', '-f', 'null', '-'],
    60_000,
    owner
  )
  return parseFrameColor(out)
}

let scratchSweep: Promise<void> | null = null

export async function changedWithin(file: string, ms: number): Promise<boolean> {
  const stat = await fs.promises.stat(file).catch(() => null)
  return !!stat && Date.now() - stat.mtimeMs < ms
}

// another process of the headless tool can be using the folder right now
const SCRATCH_AGE_MS = 60 * 60 * 1000

async function sweepScratch(dir: string): Promise<void> {
  const names = await fs.promises.readdir(dir).catch(() => [])
  await Promise.all(names.map(async (name) => {
    const file = path.join(dir, name)
    if (!(await changedWithin(file, SCRATCH_AGE_MS))) await fs.promises.rm(file, { recursive: true, force: true }).catch(() => undefined)
  }))
}

/**
 * Short test files go under the app's data folder, not /tmp: inside a Flatpak ffmpeg runs on the host, whose /tmp is a
 * different one, but the data folder has the same path on both sides.
 */
export async function scratchDir(): Promise<string> {
  const dir = path.join(getDataPath(), 'video-tmp')
  await fs.promises.mkdir(dir, { recursive: true })
  scratchSweep ??= sweepScratch(dir)
  await scratchSweep
  return dir
}

export function ffprobeSource(): Source | undefined {
  if (fs.existsSync(downloadedBinary('ffprobe'))) return 'downloaded'
  return systemHas('ffprobe') ? 'system' : undefined
}

export function assetPattern(): RegExp | null {
  const arch = process.arch === 'x64' ? 'linux64' : process.arch === 'arm64' ? 'linuxarm64' : null
  return arch ? new RegExp(`^ffmpeg-n(\\d+)\\.(\\d+)-latest-${arch}-gpl-\\d+\\.\\d+\\.tar\\.xz$`) : null
}
