import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { MessageKey } from '@shared/i18n'
import { useToast } from '../components/common/Toast'
import { t } from '../i18n'

export function useSteamIds(queryKey: string[], read: () => Promise<string[]>): Set<string> {
  const { data } = useQuery({ queryKey, queryFn: read, staleTime: Infinity })
  return useMemo(() => new Set(data ?? []), [data])
}

interface BatchTexts {
  start: MessageKey
  done: MessageKey
  someFailed: MessageKey
}

export function useSteamBatch() {
  const { showToast } = useToast()

  return async (
    ids: string[],
    send: (id: string) => Promise<unknown>,
    texts: BatchTexts,
    record?: (confirmedIds: string[]) => void
  ): Promise<void> => {
    if (ids.length > 1) showToast(t(texts.start, { count: ids.length }))

    const results = await Promise.allSettled(ids.map(send))
    const confirmedIds = ids.filter((_, i) => results[i].status === 'fulfilled')
    record?.(confirmedIds)

    const failed = ids.length - confirmedIds.length
    const count = confirmedIds.length
    if (failed === 0) showToast(t(texts.done, { count }))
    else showToast(t(texts.someFailed, { count, failed }), { warning: true, durationMs: 5000 })
  }
}
