import { createContext, useContext, useState, type ReactNode } from 'react'
import { useShowAdvanced } from '../../hooks/useAdvancedSettings'

/** what the settings below belong to: nothing is held visible across a change of it */
export const AdvancedScope = createContext<string | undefined>(undefined)

export const RevealAdvanced = createContext(false)

/** a setting in use stays visible, also after it went back to its default, so it doesn't vanish under the pointer */
export function useAdvancedVisible(inUse: boolean): boolean {
  const reveal = useContext(RevealAdvanced)
  const show = useShowAdvanced() || reveal
  const scope = useContext(AdvancedScope)
  const [held, setHeld] = useState({ scope, inUse })
  const sameScope = held.scope === scope
  const kept = show ? inUse : inUse || (sameScope && held.inUse)
  if (!sameScope || held.inUse !== kept) setHeld({ scope, inUse: kept })
  return show || kept
}

export default function Advanced({ inUse = false, children }: { inUse?: boolean; children: ReactNode }) {
  return useAdvancedVisible(inUse) ? <>{children}</> : null
}
