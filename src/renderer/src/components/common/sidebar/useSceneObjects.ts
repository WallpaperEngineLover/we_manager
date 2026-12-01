import { useQuery } from '@tanstack/react-query'

export function useSceneObjects(localPath: string | undefined, updatedAt: number | undefined, lweInstalled: boolean) {
  return useQuery({
    queryKey: ['lwe-objects', localPath, updatedAt],
    queryFn: () => window.electronAPI.lwe.listObjects(localPath!),
    enabled: !!localPath && lweInstalled,
    staleTime: Infinity,
    retry: false
  })
}
