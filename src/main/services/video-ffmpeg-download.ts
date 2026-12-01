import * as fs from 'fs'
import * as path from 'path'
import { type BrowserWindow } from 'electron'
import { getFfmpegDir } from '../utils/ffmpegDir'
import { downloadVerified, fetchLatestRelease, type GithubAsset } from '../utils/github'
import { retryUnreadableDurations } from '../utils/videoDurationCache'
import { t } from '../i18n'
import { assetPattern } from './video-ffmpeg'
import { encoderCache } from './video-encoders'
import { execFileAsync } from '../utils/exec'
import { OptimizeError, downloadedFfmpegBusy, progressSender, state } from './video-job-state'

const FFMPEG_BUILDS_REPO = 'BtbN/FFmpeg-Builds'

function newestAsset(assets: GithubAsset[]): GithubAsset | undefined {
  const pattern = assetPattern()
  if (!pattern) return undefined
  let best: { asset: GithubAsset; version: number } | undefined
  for (const asset of assets) {
    const m = pattern.exec(asset.name)
    if (!m) continue
    const version = Number(m[1]) * 1000 + Number(m[2])
    if (!best || version > best.version) best = { asset, version }
  }
  return best?.asset
}

export async function downloadFfmpeg(win: BrowserWindow): Promise<void> {
  if (downloadedFfmpegBusy()) throw new OptimizeError('busy', t('optimize.errBusy'))
  state.downloading = true
  const send = progressSender(win, 'ffmpeg')
  const dir = getFfmpegDir()
  const archive = `${dir}.download.tar.xz`
  const staging = `${dir}.staging`
  try {
    const release = await fetchLatestRelease(FFMPEG_BUILDS_REPO)
    const asset = release && newestAsset(release.assets)
    if (!asset) throw new Error(t('optimize.errNoBuild'))
    const sizeMb = Math.round(asset.size / 1_048_576)
    send({
      stage: 'downloading',
      percentage: 0,
      message: t('optimize.downloading', { size: sizeMb })
    })
    await fs.promises.mkdir(path.dirname(dir), { recursive: true })
    await downloadVerified(asset, archive, (fraction) => {
      send({
        stage: 'downloading',
        percentage: Math.round(fraction * 90),
        message: t('optimize.downloading', { size: sizeMb })
      })
    })

    send({
      stage: 'unpacking',
      percentage: 92,
      message: t('optimize.unpacking')
    })
    await fs.promises.rm(staging, { recursive: true, force: true })
    await fs.promises.mkdir(staging, { recursive: true })
    await execFileAsync(
      'tar',
      ['-xJf', archive, '-C', staging, '--strip-components=2', '--wildcards', '*/bin/ffmpeg', '*/bin/ffprobe'],
      { timeout: 600_000 }
    )
    for (const tool of ['ffmpeg', 'ffprobe']) {
      await fs.promises.chmod(path.join(staging, tool), 0o755)
    }
    await execFileAsync(path.join(staging, 'ffmpeg'), ['-version'], {
      timeout: 15_000
    })

    await fs.promises.rm(dir, { recursive: true, force: true })
    await fs.promises.rename(staging, dir)
    encoderCache.delete('downloaded')
    retryUnreadableDurations()
    send({ stage: 'done', percentage: 100 })
  } catch (err) {
    send({ stage: 'error', percentage: 0, message: (err as Error).message })
    throw err
  } finally {
    // the files of this run are gone before another download may use the same names
    await fs.promises.rm(archive, { force: true }).catch(() => undefined)
    await fs.promises.rm(staging, { recursive: true, force: true }).catch(() => undefined)
    state.downloading = false
  }
}

export async function removeDownloadedFfmpeg(): Promise<void> {
  if (downloadedFfmpegBusy()) throw new OptimizeError('busy', t('optimize.errBusy'))
  state.removing = true
  try {
    await fs.promises.rm(getFfmpegDir(), { recursive: true, force: true })
    encoderCache.delete('downloaded')
  } finally {
    state.removing = false
  }
}
