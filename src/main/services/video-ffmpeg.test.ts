import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ data: '' }))
vi.mock('../utils/paths', () => ({ getDataPath: () => m.data }))
vi.mock('../utils/flatpak', () => ({ isFlatpak: () => false }))
vi.mock('../utils/platform', () => ({ isCommandAvailable: () => true }))

const { scratchDir } = await import('./video-ffmpeg')

it('clears old test files but not those another process is using', async () => {
  m.data = fs.mkdtempSync(path.join(os.tmpdir(), 'scratch-'))
  const dir = path.join(m.data, 'video-tmp')
  fs.mkdirSync(dir)
  const old = path.join(dir, 'trial-1.mkv')
  const fresh = path.join(dir, 'probe-2-hevc_nvenc.mkv')
  for (const file of [old, fresh]) fs.writeFileSync(file, 'x')
  const yesterday = Date.now() / 1000 - 24 * 60 * 60
  fs.utimesSync(old, yesterday, yesterday)
  expect(await scratchDir()).toBe(dir)
  expect(fs.readdirSync(dir)).toEqual(['probe-2-hevc_nvenc.mkv'])
  fs.rmSync(m.data, { recursive: true, force: true })
})
