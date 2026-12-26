import { useEffect } from 'react'
import { useQuery, type Query } from '@tanstack/react-query'

const EMPTY_STALE_MS = 5 * 60_000

const isEmpty = (data: unknown): boolean => data === null || data === undefined || (Array.isArray(data) && data.length === 0)

/**
 * For what is read from a wallpaper's files, with the stamp in the key: kept until the app closes, a changed file has
 * another key. An empty answer can also be an engine or ffprobe that was missing, so it is asked for again
 */
const fileQueryOptions = {
  gcTime: Infinity,
  staleTime: (query: Query<any, any, any, any>) => (isEmpty(query.state.data) ? EMPTY_STALE_MS : Infinity),
  refetchOnWindowFocus: false,
  retry: false
} as const

export function useFileQuery<T>(name: string, localPath: string | undefined, stamp: string | undefined, enabled: boolean, read: (path: string) => Promise<T>) {
  return useQuery({
    queryKey: [name, localPath, stamp],
    queryFn: () => read(localPath!),
    enabled: enabled && !!localPath && stamp !== undefined,
    ...fileQueryOptions
  })
}

/** Looked at again whenever the sidebar opens, the library changes or the window gets the focus back (from an editor) */
export function useWallpaperStamp(localPath: string | undefined): string | undefined {
  const { data, refetch } = useQuery({
    queryKey: ['library', 'stamp', localPath],
    queryFn: () => window.electronAPI.lwe.wallpaperStamp(localPath!),
    enabled: !!localPath,
    staleTime: 0
  })

  // react-query looks again only after the page was hidden, which switching to another window does not do
  useEffect(() => {
    if (!localPath) return
    const look = (): void => { void refetch({ cancelRefetch: false }) }
    window.addEventListener('focus', look)
    return () => { window.removeEventListener('focus', look) }
  }, [localPath, refetch])

  return data
}
