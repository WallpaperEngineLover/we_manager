import * as path from 'path'
import { dataHome } from '../../../src/main/utils/xdg'

export function getDataPath(): string {
  return process.env.WE_VIDEO_TOOLS_DATA || path.join(dataHome(), 'linux-wallpaperengine-editor')
}
