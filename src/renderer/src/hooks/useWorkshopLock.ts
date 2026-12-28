import { useQuery } from '@tanstack/react-query'
import type { WorkshopLockState } from '@shared/types'

export const WORKSHOP_LOCK_KEY = ['workshop-lock']

export function useWorkshopLock(): WorkshopLockState | undefined {
  const { data } = useQuery({
    queryKey: WORKSHOP_LOCK_KEY,
    queryFn: () => window.electronAPI.workshopLock.get(),
    staleTime: Infinity
  })

  return data
}
