import { useEffect, useState } from 'react'
import { isDialogOpen } from '../../utils/dom'

const carriesFiles = (e: DragEvent): boolean => !!e.dataTransfer?.types.includes('Files')
// a form opened under another dialog (publish, delete uploads) would wait there unseen
const otherDialogOpen = (): boolean => isDialogOpen('[data-takes-file-drops]')

/**
 * Files dragged into the window from outside. A drag that started in the page (a card, whose picture also announces
 * "Files") is left to its own targets, and so is any drop while a dialog other than the new wallpaper form is open.
 */
export function useFileDrop(onDrop: (files: File[]) => void): boolean {
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    let internal = false
    let shown = false
    const show = (on: boolean): void => {
      if (on === shown) return
      shown = on
      setDragging(on)
    }
    const outside = (e: DragEvent): boolean => !internal && carriesFiles(e) && !otherDialogOpen()
    const reset = (): void => {
      internal = false
      show(false)
    }
    const start = (): void => { internal = true }
    const over = (e: DragEvent): void => {
      if (!outside(e)) return
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
      show(true)
    }
    const leave = (e: DragEvent): void => {
      if (!e.relatedTarget) show(false)
    }
    const drop = (e: DragEvent): void => {
      if (outside(e)) {
        e.preventDefault()
        onDrop([...(e.dataTransfer?.files ?? [])])
      }
      reset()
    }
    const listeners = [
      ['dragstart', start],
      ['dragend', reset],
      ['dragover', over],
      ['dragleave', leave],
      ['drop', drop],
      // never fires during a drag, so whatever one was is over
      ['mousemove', reset]
    ] as const
    for (const [type, listener] of listeners) window.addEventListener(type, listener as EventListener, { signal: controller.signal })
    return () => controller.abort()
  }, [onDrop])

  return dragging
}
