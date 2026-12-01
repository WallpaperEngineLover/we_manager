import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { WorkshopLockState } from '@shared/types'

const KEY = ['workshop-lock']

export function useWorkshopLock(): WorkshopLockState | undefined {
  const queryClient = useQueryClient()
  const { data } = useQuery({
    queryKey: KEY,
    queryFn: () => window.electronAPI.workshopLock.get(),
    staleTime: Infinity
  })

  useEffect(
    () => window.electronAPI.on.workshopLock((state) => { queryClient.setQueryData(KEY, state) }),
    [queryClient]
  )

  return data
}
