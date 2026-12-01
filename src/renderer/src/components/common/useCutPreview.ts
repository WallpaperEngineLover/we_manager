import { useEffect, type RefObject } from 'react'
import type { CutRange } from '@shared/video-tools'

export function nextKeptStart(ranges: CutRange[], now: number): number | null {
  if (ranges.length === 0 || ranges.some((r) => now >= r.start && now < r.end)) return null
  return (ranges.find((r) => r.start > now) ?? ranges[0]).start
}

export function useCutPreview(video: RefObject<HTMLVideoElement | null>, active: boolean, rangesRef: RefObject<CutRange[]>) {
  useEffect(() => {
    const el = video.current
    if (!active || !el) return
    let frame = 0
    const tick = () => {
      if (!el.paused) {
        const jump = nextKeptStart(rangesRef.current, el.currentTime)
        if (jump !== null) el.currentTime = jump
      }
      frame = requestAnimationFrame(tick)
    }
    const start = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(tick)
    }
    const stop = () => { cancelAnimationFrame(frame) }
    el.addEventListener('play', start)
    el.addEventListener('pause', stop)
    el.addEventListener('ended', stop)
    if (!el.paused) start()
    return () => {
      stop()
      el.removeEventListener('play', start)
      el.removeEventListener('pause', stop)
      el.removeEventListener('ended', stop)
    }
  }, [video, active, rangesRef])
}
