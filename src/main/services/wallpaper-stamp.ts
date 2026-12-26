import * as path from 'path'
import { uiLanguage } from '../i18n'
import { containedPath } from '../utils/contained'
import { fileStamp } from '../utils/fsutil'
import { presetBaseDir, readProjectJson } from '../utils/projectJson'
import { findWeAssetsDir, getLweBinaryPath } from './lwe-binary'

const SCENE_FILES = ['project.json', 'scene.json', 'scene.pkg', 'gifscene.json', 'gifscene.pkg']

/**
 * Changes with everything the engine's lists and the video length are made from: the wallpaper's files, those of the
 * wallpaper a preset builds on, the engine that reads them, WE's own assets and the language of the property names
 */
export async function wallpaperStamp(localPath: string): Promise<string> {
  const project = await readProjectJson(localPath)
  const main = typeof project?.file === 'string' ? containedPath(localPath, project.file) : undefined
  const baseDir = project && presetBaseDir(localPath, project)
  const files = [
    ...SCENE_FILES.map((name) => path.join(localPath, name)),
    ...(main ? [main] : []),
    ...(baseDir ? SCENE_FILES.map((name) => path.join(baseDir, name)) : []),
    getLweBinaryPath()
  ]
  return [...(await Promise.all(files.map(fileStamp))), findWeAssetsDir() ?? '', uiLanguage()].join('|')
}
