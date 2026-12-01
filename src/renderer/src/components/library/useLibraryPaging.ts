import { useMemo } from 'react'
import type { WallpaperMeta } from '@shared/types'
import { loadPageSize, usePersistentState, useSessionState } from '../../hooks/usePersistentState'
import { useResetPageOnChange } from '../../hooks/useResetPageOnChange'

export function useLibraryPaging(items: WallpaperMeta[], resetParts: unknown[]) {
  const [page, setPage] = useSessionState('we-library-page', 1)
  const [pageSize, setPageSize] = usePersistentState('we-library-page-size', 50, loadPageSize)

  const totalItems = items.length
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize))
  const safePage = Math.min(page, totalPages)
  const wallpapers = useMemo(
    () => items.slice((safePage - 1) * pageSize, safePage * pageSize),
    [items, safePage, pageSize]
  )

  useResetPageOnChange([...resetParts, pageSize], setPage)

  return { page, setPage, pageSize, setPageSize, totalItems, totalPages, safePage, wallpapers }
}
