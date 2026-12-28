import { useState, useCallback, useEffect, useMemo } from 'react'
import { toggleInSet } from '../utils/array'
import { isDialogOpen, isEditingText } from '../utils/dom'
import { clickSelection } from '../utils/gridSelection'
import { useMarquee } from './useMarquee'

interface UseSelectableGridOptions {
  ids: string[]
  /** Over all pages; what is picked and then filtered out or gone does not count as selected */
  shownIds?: ReadonlySet<string>
  dataAttr: string
  onOpenDetail?: (id: string, e: React.MouseEvent) => void
}

type SetSelection = (update: (prev: Set<string>) => Set<string>) => void

const withIds = (added: string[]) => (prev: Set<string>): Set<string> => new Set([...prev, ...added])

function handleSelectionKey(e: KeyboardEvent, ids: string[], setSelectedIds: SetSelection): void {
  if (isDialogOpen()) return
  if (e.key === 'Escape') {
    setSelectedIds(() => new Set())
    return
  }
  if (!(e.ctrlKey || e.metaKey) || e.key !== 'a' || isEditingText()) return
  e.preventDefault()
  setSelectedIds(() => new Set(ids))
}

export function useSelectableGrid({ ids, shownIds, dataAttr, onOpenDetail }: UseSelectableGridOptions) {
  const [picked, setSelectedIds] = useState<Set<string>>(new Set())
  const selectedIds = useMemo(() => (shownIds ? new Set([...picked].filter((id) => shownIds.has(id))) : picked), [picked, shownIds])
  const [lastClickedId, setLastClickedId] = useState<string | null>(null)
  const { marquee, containerProps } = useMarquee(dataAttr, setSelectedIds)

  const handleCardSelect = useCallback(
    (id: string, e: React.MouseEvent) => {
      const action = clickSelection(ids, lastClickedId, id, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey })
      if (action.kind === 'toggle') {
        setSelectedIds((prev) => toggleInSet(prev, id))
        setLastClickedId(id)
        return
      }
      if (action.kind === 'range') {
        if (action.ids.length > 0) setSelectedIds(withIds(action.ids))
        return
      }
      setSelectedIds(new Set([id]))
      setLastClickedId(id)
      onOpenDetail?.(id, e)
    },
    [ids, lastClickedId, onOpenDetail]
  )

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => { handleSelectionKey(e, ids, setSelectedIds) }
    window.addEventListener('keydown', onKeyDown)
    return () => { window.removeEventListener('keydown', onKeyDown) }
  }, [ids])

  const selectForContextMenu = useCallback(
    (id: string): string[] => {
      if (selectedIds.has(id)) return [...selectedIds]
      setSelectedIds(new Set([id]))
      return [id]
    },
    [selectedIds]
  )

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set())
    setLastClickedId(null)
  }, [])

  return {
    selectedIds,
    clearSelection,
    selectForContextMenu,
    handleCardSelect,
    containerProps,
    marquee
  }
}
