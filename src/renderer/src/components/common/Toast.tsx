import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { CheckCircle2, TriangleAlert } from 'lucide-react'
import clsx from 'clsx'

interface ToastOptions {
  warning?: boolean
  durationMs?: number
}

interface ToastItem {
  id: number
  message: string
  warning: boolean
}

export const WARNING = { warning: true, durationMs: 6000 }

export type ShowToast = (message: string, options?: ToastOptions) => void

interface ToastContextValue {
  showToast: ShowToast
}

const ToastContext = createContext<ToastContextValue | null>(null)

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used within a ToastProvider')
  return ctx
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const nextId = useRef(0)

  const showToast = useCallback((message: string, options: ToastOptions = {}) => {
    const id = nextId.current++
    setToasts((prev) => [...prev, { id, message, warning: !!options.warning }])
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }, options.durationMs ?? 2000)
  }, [])
  // every card uses this context, a toast coming or going must not draw them again
  const context = useMemo(() => ({ showToast }), [showToast])

  return (
    <ToastContext.Provider value={context}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex flex-col items-end gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={clsx(
              'flex max-w-sm items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium text-white shadow-2xl shadow-black/30 backdrop-blur-md',
              t.warning ? 'border-amber-500/30 bg-amber-600/90' : 'border-green-500/30 bg-green-600/90'
            )}
          >
            {t.warning ? <TriangleAlert size={13} className="shrink-0" /> : <CheckCircle2 size={13} className="shrink-0" />}
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}
