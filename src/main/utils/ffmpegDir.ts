import * as path from 'path'
import { dataHome } from './xdg'

export function getFfmpegDir(): string {
  return path.join(dataHome(), 'we-manager', 'ffmpeg')
}
