import { useFileQuery } from '../../../hooks/useWallpaperStamp'

export function useSceneObjects(localPath: string | undefined, stamp: string | undefined, lweInstalled: boolean) {
  return useFileQuery('lwe-objects', localPath, stamp, lweInstalled, (path) => window.electronAPI.lwe.listObjects(path))
}
