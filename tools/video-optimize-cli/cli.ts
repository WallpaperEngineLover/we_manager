import { spawnSync } from 'child_process'
import * as readline from 'readline'
import * as path from 'path'
import {
  CRF_DEFAULT,
  CRF_MAX,
  CRF_MIN,
  DEFAULT_VIDEO_SETTINGS,
  ENCODER_LABELS,
  FPS_TARGETS,
  SCALE_TARGETS,
  normalizeVideoSettings,
  planQuickOptimize,
  targetSize,
  type OptimizeOptions
} from '@shared/video-tools'
import { readProjectJsonSync } from '../../src/main/utils/projectJson'
import {
  cancelOptimize,
  downloadFfmpeg,
  finishOptimize,
  getVideoToolsStatus,
  probeFile,
  startOptimize,
  validateOptions
} from '../../src/main/services/video-tools.service'
import { registerProject } from './stubs/library.service'
import { setVideoToolSettings } from './stubs/config.service'

function emit(value: Record<string, unknown>): void {
  process.stdout.write(JSON.stringify(value) + '\n')
}

const progressWindow = {
  isDestroyed: () => false,
  webContents: { send: (_channel: string, payload: Record<string, unknown>) => emit({ event: 'progress', ...payload }) }
} as never

function fail(err: unknown): never {
  const kind = (err as { kind?: string }).kind
  emit({ event: 'error', message: (err as Error).message ?? String(err), ...(kind ? { kind } : {}) })
  process.exit(1)
}

function parseJson(text: string | undefined, what: string): Record<string, unknown> {
  try {
    const value = JSON.parse(text ?? '{}') as unknown
    if (value && typeof value === 'object') return value as Record<string, unknown>
  } catch {
  }
  throw new Error(`${what} is not a JSON object`)
}

async function answer(): Promise<'keep' | 'discard'> {
  const lines = readline.createInterface({ input: process.stdin })
  return new Promise((resolve) => {
    lines.on('line', (line) => {
      const word = line.trim().toLowerCase()
      if (word === 'keep' || word === 'discard') {
        resolve(word)
        lines.close()
      }
    })
    lines.on('close', () => resolve('discard'))
  })
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2)

  switch (command) {
    case 'describe':
      emit({
        event: 'describe',
        encoderLabels: ENCODER_LABELS,
        scaleTargets: SCALE_TARGETS,
        fpsTargets: FPS_TARGETS,
        crf: { min: CRF_MIN, max: CRF_MAX, default: CRF_DEFAULT },
        defaults: DEFAULT_VIDEO_SETTINGS
      })
      return
    case 'status':
      emit({
        event: 'status',
        ...(await getVideoToolsStatus()),
        hasSystemFfmpeg: spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0
      })
      return
    case 'download-ffmpeg': {
      process.on('SIGTERM', () => process.exit(1))
      await downloadFfmpeg(progressWindow)
      emit({ event: 'finished' })
      return
    }
    case 'probe':
      emit({ event: 'probe', ...(await probeFile(path.resolve(rest[0] ?? ''))) })
      return
    case 'plan': {
      const info = await probeFile(path.resolve(rest[0] ?? ''))
      const plan = planQuickOptimize(info, normalizeVideoSettings(parseJson(rest[1], 'the settings')))
      emit({ event: 'plan', info, ...plan })
      return
    }
    case 'check': {
      const info = await probeFile(path.resolve(rest[0] ?? ''))
      const options = parseJson(rest[1], 'the options') as unknown as OptimizeOptions
      validateOptions(info, options)
      emit({
        event: 'check',
        ok: true,
        info,
        resultSize: options.scale ? targetSize(info, options.scale, options.scale.mode) : null
      })
      return
    }
    case 'optimize': {
      const folder = path.resolve(rest[0] ?? '')
      const options = parseJson(rest[1], 'the options') as unknown as OptimizeOptions
      const project = readProjectJsonSync(folder)
      if (!project?.file) throw new Error('the folder has no project.json with a video file')
      setVideoToolSettings(normalizeVideoSettings({ backupOriginal: false, ...parseJson(rest[2], 'the settings') }))
      registerProject('project', folder, project.file)
      let reviewing = false
      const stop = (): void => {
        if (!reviewing) {
          cancelOptimize()
          return
        }
        void finishOptimize('project', false).catch(() => undefined).finally(() => process.exit(1))
      }
      process.on('SIGTERM', stop)
      process.on('SIGINT', stop)
      const result = await startOptimize('project', options, progressWindow)
      emit({ event: 'result', ...result })
      reviewing = true
      const choice = await answer()
      reviewing = false
      await finishOptimize('project', choice === 'keep')
      emit({ event: 'finished', kept: choice === 'keep' })
      return
    }
    default:
      throw new Error(`unknown command ${command ?? ''} (describe, status, probe, plan, check, optimize)`)
  }
}

main().then(
  () => process.exit(0),
  (err) => fail(err)
)
