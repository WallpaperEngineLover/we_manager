import { useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { AppConfigSnapshot } from '@shared/types'
import { ipcMessage } from '@shared/ipcError'
import { WARNING, useToast } from '../components/common/Toast'
import { saveConfig, useConfig } from './queries'
import { useStableCallback } from './useStableCallback'

type SwitchKey = { [K in keyof AppConfigSnapshot]-?: AppConfigSnapshot[K] extends boolean ? K : never }[keyof AppConfigSnapshot]

export function useConfigToggle(key: SwitchKey, save: (value: boolean) => Promise<unknown>) {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const on = useConfig()?.[key] ?? false

  const toggle = useStableCallback(async () => {
    const config = queryClient.getQueryData<AppConfigSnapshot>(['config'])
    if (!config) return
    const next = !config[key]
    try {
      await saveConfig(queryClient, { [key]: next }, () => save(next))
    } catch (err) {
      showToast(ipcMessage(err), WARNING)
    }
  })

  return useMemo(() => ({ on, toggle }), [on, toggle])
}
