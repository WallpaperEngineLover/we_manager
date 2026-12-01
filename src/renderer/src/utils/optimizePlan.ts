import {
  FPS_TARGETS,
  fpsFilter,
  isHevc,
  normalizeFps,
  targetSize,
  type ScaleMode,
  type VideoInfo,
  type VideoProbe,
  type VideoToolsStatus
} from '@shared/video-tools'
import { cutProblem } from '../components/common/CutRangesEditor'
import type { CutPartText } from '../components/common/CutRangesParts'

export interface ScaleChoice {
  key: string
  label: string
  width: number
  height: number
}

 interface OptimizeForm {
  mode: ScaleMode
  target: string
  customW: string
  customH: string
  scaleOn: boolean
  cutOn: boolean
  cutParts: CutPartText[]
  fastCut: boolean
  force: boolean
  convert: boolean
  audioOff: boolean
  fpsOn: boolean
  fpsPick: string
  fpsText: string
}

export type OptimizePhase = 'loading' | 'ready' | 'running' | 'review' | 'error' | 'background'

function planScale(form: OptimizeForm, choices: ScaleChoice[], info: VideoInfo | undefined) {
  const { mode, target, customW, customH } = form
  const picked = target === 'custom' ? 'custom' : (choices.find((c) => c.key === target) ?? choices[0])?.key ?? 'custom'
  const hit = choices.find((c) => c.key === picked)
  const box = picked === 'custom' ? { width: Number(customW), height: Number(customH) } : hit ? { width: hit.width, height: hit.height } : null
  const outSize = info && box ? targetSize(info, box, mode) : null
  return { picked, box, outSize }
}

function planFps(form: OptimizeForm, info: VideoInfo | undefined) {
  const { fpsOn, fpsPick, fpsText } = form
  const fpsChoices = info ? FPS_TARGETS.filter((n) => fpsFilter(info, n)) : []
  const fpsCanLower = !!info && !!fpsFilter(info, 1)
  const fpsShown = fpsPick === 'custom' || fpsChoices.includes(Number(fpsPick)) ? fpsPick : fpsChoices.length > 0 ? String(fpsChoices[0]) : 'custom'
  const fpsValue = fpsShown === 'custom' ? normalizeFps(Number(fpsText)) : Number(fpsShown)
  const fpsValid = !!info && !!fpsFilter(info, fpsValue)
  const fpsActive = fpsOn && fpsCanLower && fpsValid
  return { fpsChoices, fpsCanLower, fpsShown, fpsValue, fpsValid, fpsActive }
}

function planEncoding(form: OptimizeForm, info: VideoInfo | undefined, fpsActive: boolean) {
  const { scaleOn, cutOn, cutParts, fastCut, force, convert } = form
  const hevc = info ? isHevc(info.codec) : false
  const fastCutAllowed = cutOn && cutParts.length === 1 && !scaleOn && !fpsActive && !(hevc && force)
  const copying = fastCut && fastCutAllowed
  const reencode = !hevc && (convert || scaleOn || fpsActive || (cutOn && !copying))
  const needsEncoder = scaleOn || fpsActive || reencode || (hevc && (force || (cutOn && !copying)))
  return { hevc, fastCutAllowed, copying, reencode, needsEncoder }
}

export function optimizePlan(
  form: OptimizeForm,
  choices: ScaleChoice[],
  probe: VideoProbe | null,
  status: VideoToolsStatus | null,
  phase: OptimizePhase
) {
  const { scaleOn, cutOn, cutParts, force, convert, audioOff, fpsOn } = form
  const info = probe?.info

  const { picked, box, outSize } = planScale(form, choices, info)
  const { fpsChoices, fpsCanLower, fpsShown, fpsValue, fpsValid, fpsActive } = planFps(form, info)
  const { hevc, fastCutAllowed, copying, reencode, needsEncoder } = planEncoding(form, info, fpsActive)

  const cutValid = !!info && cutProblem(cutParts, info.duration) === null
  const cutCount = cutParts.length
  const noEncoder = !!status && status.encoders.length === 0
  const dropAudio = audioOff && !!info?.hasAudio
  const nothingToDo = !scaleOn && !fpsActive && !cutOn && !dropAudio && (hevc ? !force : !convert)
  const canStart =
    phase === 'ready' && !nothingToDo && !(fpsOn && fpsCanLower && !fpsValid) && (!scaleOn || !!outSize) && (!cutOn || cutValid) && !(needsEncoder && noEncoder)

  return {
    info,
    hevc,
    picked,
    box,
    outSize,
    cutValid,
    cutCount,
    fpsChoices,
    fpsCanLower,
    fpsShown,
    fpsValue,
    fpsValid,
    fpsActive,
    fastCutAllowed,
    copying,
    reencode,
    needsEncoder,
    noEncoder,
    dropAudio,
    nothingToDo,
    canStart
  }
}
