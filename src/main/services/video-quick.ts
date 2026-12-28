import { type BrowserWindow } from 'electron'
import { IpcChannels } from '@shared/ipc-channels'
import { planQuickOptimize, type QuickLine, type QuickReport } from '@shared/video-tools'
import { getWallpaper } from './library.service'
import { getWallpapersInUse } from './display.service'
import { getVideoToolSettings } from './config.service'
import { notifyWindow } from '../utils/notifyWindow'
import { t } from '../i18n'
import { getVideoToolsStatus } from './video-encoders'
import { trimAsCut } from '@shared/videoTrim'
import { OptimizeError, ffmpegFolderBusy, optimizeBusy, state } from './video-job-state'
import { probeFile, requireVideo } from './video-probe'
import { startOptimize } from './video-optimize'
import { finishOptimize, hasStagedResult } from './video-staged'


type Settings = ReturnType<typeof getVideoToolSettings>

async function optimizeOne(id: string, title: string, settings: Settings, trim: boolean, win: BrowserWindow, report: QuickReport): Promise<'next' | 'stop'> {
  const line = (kind: QuickLine['kind'], text: string): void => {
    report.lines.push({ id, title, kind, text })
  }
  const skip = (reason: string): void => {
    line('skipped', t('quick.skipped', { title, id, reason }))
  }
  if (optimizeBusy()) {
    skip(t('quick.reasonBusy'))
    return 'next'
  }
  try {
    const { file, wallpaper } = requireVideo(id)
    if (getWallpapersInUse().has(id)) {
      skip(t('optimize.errInUse'))
      return 'next'
    }
    const info = await probeFile(file)
    const plan = planQuickOptimize(info, settings, trim ? trimAsCut(wallpaper, info.duration) : null)
    if ('skip' in plan) {
      skip(plan.skip === 'hevc' ? t('quick.reasonHevc') : t('quick.reasonHevcSize', { size: plan.size }))
      return 'next'
    }
    const result = await startOptimize(id, plan.options, win)
    if (result.newSize >= result.originalSize) {
      await finishOptimize(id, false)
      skip(t('quick.reasonBigger'))
      return 'next'
    }
    await finishOptimize(id, true)
    report.optimized++
    report.savedBytes += result.originalSize - result.newSize
    if (getVideoToolSettings().backupOriginal) report.originalsKept = true
  } catch (err) {
    const message = (err as Error).message
    if (hasStagedResult() === id) await finishOptimize(id, false).catch(() => undefined)
    const kind = err instanceof OptimizeError ? err.kind : null
    if (state.quickCancelled && kind === 'cancelled') return 'stop'
    if (kind === 'busy') skip(t('quick.reasonBusy'))
    else if (kind === 'skip') skip(message)
    else line('failed', t('quick.failed', { title, id, error: message }))
  }
  return 'next'
}

export async function quickOptimize(ids: string[], win: BrowserWindow, trimAnswer = false): Promise<QuickReport> {
  if (state.quickRunning || ffmpegFolderBusy()) throw new OptimizeError('busy', t('optimize.errBusy'))
  const report: QuickReport = { lines: [], optimized: 0, savedBytes: 0, originalsKept: false }
  let settings = getVideoToolSettings()
  const trim = settings.trimMode === 'auto' || (settings.trimMode === 'ask' && trimAnswer)
  state.quickRunning = true
  state.quickCancelled = false
  try {
    const { encoders } = await getVideoToolsStatus()
    if (settings.encoder !== 'auto' && !encoders.some((o) => o.encoder === settings.encoder)) {
      settings = { ...settings, encoder: 'auto' }
    }
    for (const [index, id] of ids.entries()) {
      if (state.quickCancelled) break
      const title = getWallpaper(id)?.title ?? id
      notifyWindow(win, IpcChannels.EVENT_VIDEO_TOOLS_QUICK, { done: index, total: ids.length, id, title })
      if ((await optimizeOne(id, title, settings, trim, win, report)) === 'stop') break
    }
  } finally {
    state.quickRunning = false
  }
  return report
}
