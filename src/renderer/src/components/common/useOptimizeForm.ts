import { useState } from 'react'
import {
  CRF_DEFAULT,
  FPS_TARGETS,
  SCALE_TARGETS,
  fpsFilter,
  isHevc,
  targetSize,
  type HevcEncoder,
  type ScaleMode,
  type VideoProbe,
  type VideoToolSettings,
  type VideoToolsStatus
} from '@shared/video-tools'
import { formatVideoTimeExact } from '@shared/videoTrim'
import { partsFromRanges } from './CutRangesEditor'
import type { CutPartText } from './CutRangesParts'

export function useOptimizeForm() {
  const [encoder, setEncoder] = useState<HevcEncoder | 'auto'>('auto')
  const [crf, setCrf] = useState(CRF_DEFAULT)
  const [force, setForce] = useState(false)
  const [convert, setConvert] = useState(true)
  const [scaleOn, setScaleOn] = useState(false)
  const [target, setTarget] = useState('')
  const [customW, setCustomW] = useState('1920')
  const [customH, setCustomH] = useState('1080')
  const [mode, setMode] = useState<ScaleMode>('fit')
  const [audioOff, setAudioOff] = useState(false)
  const [fpsOn, setFpsOn] = useState(false)
  const [fpsPick, setFpsPick] = useState('30')
  const [fpsText, setFpsText] = useState('30')
  const [cutOn, setCutOn] = useState(false)
  const [cutParts, setCutParts] = useState<CutPartText[]>([{ start: '0:00', end: '' }])
  const [fastCut, setFastCut] = useState(false)

  function applyDefaults(defaults: VideoToolSettings, status: VideoToolsStatus, probe: VideoProbe) {
    const { info } = probe
    const known = defaults.encoder === 'auto' || status.encoders.some((o) => o.encoder === defaults.encoder)
    setEncoder(known ? defaults.encoder : 'auto')
    setCrf(defaults.crf)
    if (defaults.removeAudio && info.hasAudio) setAudioOff(true)
    setMode(defaults.scaleMode)
    const preset = defaults.scaleTo === 'none' ? null : SCALE_TARGETS[defaults.scaleTo]
    if (preset && targetSize(info, preset, defaults.scaleMode)) {
      setScaleOn(true)
      setTarget(`preset:${preset.label}`)
    }
    if (defaults.maxFps && fpsFilter(info, defaults.maxFps)) {
      setFpsOn(true)
      setFpsText(String(defaults.maxFps))
      setFpsPick(FPS_TARGETS.includes(defaults.maxFps) ? String(defaults.maxFps) : 'custom')
    }
    if (probe.trim.length > 0 && defaults.trimMode !== 'never') {
      setCutParts(partsFromRanges(probe.trim))
      setCutOn(defaults.trimMode === 'auto')
    } else {
      setCutParts([{ start: '0:00', end: formatVideoTimeExact(info.duration) }])
    }
    setConvert(!isHevc(info.codec))
  }

  return {
    applyDefaults,
    encoder,
    setEncoder,
    crf,
    setCrf,
    force,
    setForce,
    convert,
    setConvert,
    scaleOn,
    setScaleOn,
    target,
    setTarget,
    customW,
    setCustomW,
    customH,
    setCustomH,
    mode,
    setMode,
    audioOff,
    setAudioOff,
    fpsOn,
    setFpsOn,
    fpsPick,
    setFpsPick,
    fpsText,
    setFpsText,
    cutOn,
    setCutOn,
    cutParts,
    setCutParts,
    fastCut,
    setFastCut
  }
}

export type OptimizeFormState = ReturnType<typeof useOptimizeForm>
