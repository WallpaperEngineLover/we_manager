import type { HevcEncoder, OptimizeOptions, ScaleMode } from '@shared/video-tools'
import { parseParts } from '../components/common/CutRangesEditor'
import type { CutPartText } from '../components/common/CutRangesParts'

interface Choices {
  encoder: HevcEncoder | 'auto'
  crf: number
  force: boolean
  hevc: boolean
  scaleOn: boolean
  box: { width: number; height: number } | null
  mode: ScaleMode
  fpsActive: boolean
  fpsValue: number
  dropAudio: boolean
  reencode: boolean
  cutOn: boolean
  cutValid: boolean
  cutParts: CutPartText[]
  fastCut: boolean
  fastCutAllowed: boolean
}

export function buildOptimizeOptions(c: Choices, duration: number): OptimizeOptions {
  const options: OptimizeOptions = { encoder: c.encoder, crf: c.crf, force: c.hevc && c.force }
  if (c.scaleOn && c.box) options.scale = { ...c.box, mode: c.mode }
  if (c.fpsActive) options.fps = c.fpsValue
  if (c.dropAudio) {
    options.removeAudio = true
    if (!c.hevc && !c.reencode) options.copyVideo = true
  }
  if (c.cutOn && c.cutValid) {
    const ranges = parseParts(c.cutParts).map((r) => ({ start: r!.start, end: Math.min(r!.end, duration) }))
    const [first, ...more] = ranges
    options.cut = { ...first, copy: c.fastCut && c.fastCutAllowed, ...(more.length > 0 ? { more } : {}) }
  }
  return options
}
