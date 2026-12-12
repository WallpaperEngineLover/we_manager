import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  SCALE_TARGETS,
  targetSize,
  type OptimizeProgress,
  type OptimizeResult,
  type ScaleMode,
  type TrimMode,
  type VideoProbe,
  type VideoToolsStatus
} from '@shared/video-tools'
import { useToast } from './Toast'
import { detachOptimize } from '../../hooks/useBackgroundOptimize'
import { t } from '../../i18n'
import { useOptimizeForm } from './useOptimizeForm'
import { buildOptimizeOptions } from '../../utils/optimizeOptions'
import { optimizePlan, type OptimizePhase, type ScaleChoice } from '../../utils/optimizePlan'

const PRESETS = Object.values(SCALE_TARGETS).map((p) => ({ name: p.label, width: p.width, height: p.height }))

type Phase = OptimizePhase

const dimensions = (width: number, height: number) => t('optimize.dimensions', { width, height })

function scaleChoices(probe: VideoProbe | null, mode: ScaleMode): ScaleChoice[] {
  if (!probe) return []
  const list = [
    ...probe.screens.map((s) => ({ key: `screen:${s.width}x${s.height}`, label: `${s.name} (${dimensions(s.width, s.height)})`, width: s.width, height: s.height })),
    ...PRESETS.map((p) => ({ key: `preset:${p.name}`, label: `${p.name} (${dimensions(p.width, p.height)})`, width: p.width, height: p.height }))
  ]
  return list.filter((c) => targetSize(probe.info, c, mode))
}

// a job or result nobody decided on would keep the next job from starting
function discardPending(id: string, phase: Phase) {
  if (phase === 'running') {
    void window.electronAPI.videoTools.cancel().then(() => window.electronAPI.videoTools.finish(id, false)).catch(() => undefined)
  } else if (phase === 'review' || phase === 'error') {
    void window.electronAPI.videoTools.finish(id, false)
  }
}

export function useOptimizeSession(id: string, onClose: () => void) {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const [phase, setPhase] = useState<Phase>('loading')
  const [error, setError] = useState('')
  const [probe, setProbe] = useState<VideoProbe | null>(null)
  const [trimMode, setTrimMode] = useState<TrimMode>('ask')
  const [status, setStatus] = useState<VideoToolsStatus | null>(null)
  const [progress, setProgress] = useState<OptimizeProgress | null>(null)
  const [result, setResult] = useState<OptimizeResult | null>(null)
  const [downloading, setDownloading] = useState(false)
  const [finishing, setFinishing] = useState(false)
  const form = useOptimizeForm()
  const { encoder, crf, force, convert, scaleOn, target, customW, customH, mode, audioOff, fpsOn, fpsPick, fpsText, cutOn, cutParts, fastCut } = form
  // the job's promise and the unmount cleanup read the phase outside a render, so it is kept beside the state
  const phaseRef = useRef<Phase>('loading')
  const jobRef = useRef<Promise<OptimizeResult> | null>(null)

  function enter(next: Phase) {
    phaseRef.current = next
    setPhase(next)
  }

  // the modal is keyed by the item, so a mount starts in 'loading' with no error
  async function load() {
    try {
      const [st, defaults, pr] = await Promise.all([
        // shown even when the probe fails: a missing ffmpeg is why it fails, and the download button needs the status
        window.electronAPI.videoTools.status().then((value) => {
          setStatus(value)
          return value
        }),
        window.electronAPI.videoTools.getSettings(),
        window.electronAPI.videoTools.probe(id)
      ])
      setProbe(pr)
      setTrimMode(defaults.trimMode)
      form.applyDefaults(defaults, st, pr)
      enter('ready')
    } catch (err) {
      setError((err as Error).message)
      enter('error')
    }
  }

  useEffect(() => {
    void load()
    const off = window.electronAPI.on.videoToolsProgress((p) => {
      if (p.itemId === id || p.itemId === 'ffmpeg') setProgress(p)
    })
    return () => {
      off()
      discardPending(id, phaseRef.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const choices = useMemo(() => scaleChoices(probe, mode), [probe, mode])

  const plan = optimizePlan(
    { mode, target, customW, customH, scaleOn, cutOn, cutParts, fastCut, force, convert, audioOff, fpsOn, fpsPick, fpsText },
    choices,
    probe,
    status,
    phase
  )
  const { info } = plan

  async function runJob() {
    if (!info) return
    const options = buildOptimizeOptions({ ...plan, encoder, crf, force, scaleOn, mode, cutOn, cutParts, fastCut }, info.duration)
    setProgress(null)
    setError('')
    enter('running')
    const job = window.electronAPI.videoTools.start(id, options)
    jobRef.current = job
    try {
      const res = await job
      if (phaseRef.current === 'background') return
      setResult(res)
      enter('review')
    } catch (err) {
      if (phaseRef.current === 'background') return
      setError((err as Error).message)
      enter('ready')
    }
  }

  function toBackground() {
    if (!jobRef.current) return
    phaseRef.current = 'background'
    detachOptimize(id, jobRef.current)
    onClose()
  }

  async function finish(keep: boolean) {
    if (finishing) return
    setFinishing(true)
    try {
      await window.electronAPI.videoTools.finish(id, keep)
      if (keep) {
        showToast(t('optimize.applied'))
        void queryClient.invalidateQueries({ queryKey: ['library'] })
      }
      enter('ready')
      onClose()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setFinishing(false)
    }
  }

  async function download() {
    setDownloading(true)
    setProgress(null)
    try {
      await window.electronAPI.videoTools.download()
      enter('loading')
      setError('')
      await load()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setDownloading(false)
    }
  }

  function close() {
    if (phase === 'running' && jobRef.current) toBackground()
    else onClose()
  }

  return {
    form,
    phase,
    error,
    probe,
    trimMode,
    status,
    progress,
    result,
    downloading,
    finishing,
    choices,
    plan,
    runJob,
    toBackground,
    finish,
    download,
    close
  }
}
