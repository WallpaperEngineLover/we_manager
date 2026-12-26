import { fileSrc } from '@shared/fileSrc'

interface Previewable {
  previewLocal?: string
  previewUrl?: string
  customPreview?: string
  useOriginalPreview?: boolean
}

export function getPreviewSrc(wallpaper: Previewable | undefined): string | undefined {
  if (!wallpaper) return undefined
  if (wallpaper.customPreview && !wallpaper.useOriginalPreview) return fileSrc(wallpaper.customPreview)
  return wallpaper.previewLocal ? fileSrc(wallpaper.previewLocal) : wallpaper.previewUrl
}
