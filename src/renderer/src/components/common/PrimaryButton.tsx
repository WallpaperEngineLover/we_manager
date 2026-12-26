import type { ButtonHTMLAttributes } from 'react'
import { Loader2, type LucideIcon } from 'lucide-react'
import clsx from 'clsx'

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: LucideIcon
  busy?: boolean
}

export default function PrimaryButton({ icon: Icon, busy = false, className, children, ...rest }: Props) {
  return (
    <button
      {...rest}
      className={clsx(
        'flex items-center gap-2 rounded-lg bg-accent-600 px-4 py-2 text-sm font-medium text-white hover:bg-accent-500 disabled:opacity-50',
        className
      )}
    >
      {busy ? <Loader2 size={14} className="animate-spin" /> : Icon && <Icon size={14} />}
      {children}
    </button>
  )
}
