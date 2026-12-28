import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import App from './App'
import { ToastProvider } from './components/common/Toast'
import './assets/index.css'
import { applyCachedAppearance } from './utils/appearance'
import { queryDefaults } from './utils/queryDefaults'

applyCachedAppearance()

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      ...queryDefaults,
      retry: 1,
      staleTime: 1000 * 60 * 5
    }
  }
})

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <App />
      </ToastProvider>
    </QueryClientProvider>
  </React.StrictMode>
)
