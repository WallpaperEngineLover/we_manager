import type { ReactElement, ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, renderHook, type RenderHookOptions } from '@testing-library/react'
import { ToastProvider } from '../components/common/Toast'
import { queryDefaults } from '../utils/queryDefaults'

export function makeQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { ...queryDefaults, retry: false, gcTime: Infinity }, mutations: { retry: false } } })
}

function wrapperFor(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <ToastProvider>{children}</ToastProvider>
      </QueryClientProvider>
    )
  }
}

export function renderWithProviders(ui: ReactElement, client = makeQueryClient()) {
  return { client, ...render(ui, { wrapper: wrapperFor(client) }) }
}

export function renderHookWithProviders<Result, Props>(hook: (props: Props) => Result, options: Omit<RenderHookOptions<Props>, 'wrapper'> & { client?: QueryClient } = {}) {
  const client = options.client ?? makeQueryClient()
  return { client, ...renderHook(hook, { ...options, wrapper: wrapperFor(client) }) }
}
