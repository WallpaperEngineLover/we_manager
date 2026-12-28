import type { ChildProcess } from 'child_process'
import type { BrowserWindow } from 'electron'
import { IpcChannels } from '@shared/ipc-channels'
import type { OptimizeProgress, VideoInfo } from '@shared/video-tools'
import { notifyWindow } from '../utils/notifyWindow'

export interface Job {
  id: string
  child?: ChildProcess
  helpers: Set<ChildProcess>
  temp?: string
  cancelled: boolean
}

 interface Staged {
  id: string
  root: string
  temp: string
  original: string
  final: string
  info: VideoInfo
  cutApplied: boolean
}

export class OptimizeError extends Error {
  constructor(readonly kind: 'busy' | 'cancelled' | 'skip', message: string) {
    super(message)
  }
}

export const state = {
  job: null as Job | null,
  staged: null as Staged | null,
  finishing: false,
  quickRunning: false,
  quickCancelled: false,
  downloading: false,
  removing: false
}


export function ffmpegFolderBusy(): boolean {
  return state.downloading || state.removing
}

export function optimizeBusy(): boolean {
  return state.job !== null || state.staged !== null || ffmpegFolderBusy()
}

export function downloadedFfmpegBusy(): boolean {
  return ffmpegFolderBusy() || state.job !== null || state.quickRunning
}

export function progressSender(win: BrowserWindow, id: string): (progress: Omit<OptimizeProgress, 'itemId'>) => void {
  return (progress) => { notifyWindow(win, IpcChannels.EVENT_VIDEO_TOOLS_PROGRESS, { itemId: id, ...progress }) }
}
