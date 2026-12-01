import type { WallpaperAlignment } from './types'

export const DEFAULT_ALIGNMENT: WallpaperAlignment = { position: 50, x: 50, y: 50, zoom: 100 }

export function isDefaultAlignment(alignment: WallpaperAlignment | undefined): boolean {
  return (
    alignment === undefined ||
    (alignment.position === DEFAULT_ALIGNMENT.position &&
      alignment.x === DEFAULT_ALIGNMENT.x &&
      alignment.y === DEFAULT_ALIGNMENT.y &&
      alignment.zoom === DEFAULT_ALIGNMENT.zoom)
  )
}

export function alignmentArgs(alignment: WallpaperAlignment | undefined): string[] {
  if (alignment === undefined || isDefaultAlignment(alignment)) return []
  return [
    '--alignment-position',
    String(alignment.position),
    '--alignment-x',
    String(alignment.x),
    '--alignment-y',
    String(alignment.y),
    '--alignment-zoom',
    String(alignment.zoom)
  ]
}

export function alignmentValue(alignment: WallpaperAlignment): string {
  return `${alignment.position},${alignment.x},${alignment.y},${alignment.zoom}`
}
