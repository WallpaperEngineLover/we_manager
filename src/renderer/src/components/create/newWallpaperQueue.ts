import { useEffect, useRef, useState } from 'react'

const EVENT = 'we:new-wallpaper'

export function openNewWallpapers(paths: string[]): void {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: paths }))
}

export async function pickNewWallpapers(): Promise<void> {
  const paths = await window.electronAPI.newWallpaper.pickFiles()
  if (paths.length > 0) openNewWallpapers(paths)
}

interface QueuedFile {
  id: number
  path: string
}

export function useNewWallpaperQueue() {
  const [queue, setQueue] = useState<QueuedFile[]>([])
  const nextId = useRef(0)
  useEffect(() => {
    const add = (e: Event): void => {
      const added = (e as CustomEvent<string[]>).detail.map((path) => ({ id: nextId.current++, path }))
      setQueue((prev) => [...prev, ...added])
    }
    window.addEventListener(EVENT, add)
    return () => { window.removeEventListener(EVENT, add) }
  }, [])
  const drop = (files: QueuedFile[]): void => { setQueue((prev) => prev.filter((file) => !files.includes(file))) }
  return { queue, next: () => { setQueue((prev) => prev.slice(1)) }, drop }
}
