import { useState, useCallback, useEffect } from 'react'
import { toggleInSet } from '../utils/array'
import { isEditingText } from '../utils/dom'
import { clickSelection } from '../utils/gridSelection'
import { useMarquee } from './useMarquee'

interface UseSelectableGridOptions {
  ids: string[]
  dataAttr: string
  onOpenDetail?: (id: string, e: React.MouseEvent) => void
}

type SetSelection = (update: (prev: Set<string>) => Set<string>) => void

const withIds = (added: string[]) => (prev: Set<string>): Set<string> => new Set([...prev, ...added])

function handleSelectionKey(e: KeyboardEvent, ids: string[], setSelectedIds: SetSelection): void {
  if (e.key === 'Escape') {
    setSelectedIds(() => new Set())
    return
  }
  if (!(e.ctrlKey || e.metaKey) || e.key !== 'a' || isEditingText()) return
  e.preventDefault()
  setSelectedIds(() => new Set(ids))
}

export function useSelectableGrid({ ids, dataAttr, onOpenDetail }: UseSelectableGridOptions) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [lastClickedId, setLastClickedId] = useState<string | null>(null)
  const { marqueeRect, containerProps } = useMarquee(dataAttr, setSelectedIds)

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
    marqueeRect
  }
}
