import {
  CRF_DEFAULT,
  ENCODER_RANKING,
  clampCrf,
  cutRanges,
  fpsFilter,
  scaleFilter,
  type CutRange,
  type EncoderOption,
  type HevcEncoder,
  type OptimizeOptions,
  type VideoInfo
} from './video-tools'
import { rangeLength } from './videoTrim'

export interface EncoderArgs {
  input: string[]
  filter?: string
  output: string[]
}

export function encoderArgs(
  encoder: HevcEncoder,
  bitDepth: number,
  vaapiDevice = '/dev/dri/renderD128',
  crf = CRF_DEFAULT
): EncoderArgs {
  const tenBit = bitDepth > 8
  const x265 = String(clampCrf(crf))
  const q = String(clampCrf(crf) + 2)
  switch (encoder) {
    case 'libx265':
      return {
        input: [],
        output: ['-c:v', 'libx265', '-preset', 'medium', '-crf', x265, '-pix_fmt', tenBit ? 'yuv420p10le' : 'yuv420p']
      }
    case 'hevc_nvenc':
      return {
        input: [],
        output: [
          '-c:v', 'hevc_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', q, '-b:v', '0',
          '-pix_fmt', tenBit ? 'p010le' : 'yuv420p'
        ]
      }
    case 'hevc_qsv':
      return {
        input: [],
        output: ['-c:v', 'hevc_qsv', '-preset', 'medium', '-global_quality', q, '-pix_fmt', tenBit ? 'p010le' : 'nv12']
      }
    case 'hevc_amf':
      return {
        input: [],
        output: [
          '-c:v', 'hevc_amf', '-quality', 'balanced', '-rc', 'cqp', '-qp_i', q, '-qp_p', q,
          '-pix_fmt', tenBit ? 'p010le' : 'yuv420p'
        ]
      }
    case 'hevc_vaapi':
      return {
        input: ['-vaapi_device', vaapiDevice],
        filter: `format=${tenBit ? 'p010' : 'nv12'},hwupload`,
        output: ['-c:v', 'hevc_vaapi', '-qp', q]
      }
  }
}

export function pickEncoder(wanted: HevcEncoder | 'auto', available: EncoderOption[]): EncoderOption | undefined {
  if (wanted !== 'auto') return available.find((o) => o.encoder === wanted)
  for (const encoder of ENCODER_RANKING) {
    const hit = available.find((o) => o.encoder === encoder)
    if (hit) return hit
  }
  return undefined
}

/** output extension for HEVC: mp4, mov and mkv hold it, webm and avi do not; the spelling of a kept one stays as it is */
export function outputExtension(sourceExt: string): string {
  return ['.mp4', '.m4v', '.mov', '.mkv'].includes(sourceExt.toLowerCase()) ? sourceExt : '.mkv'
}

 interface BuildArgsInput {
  source: string
  dest: string
  info: VideoInfo
  options: OptimizeOptions
  encoder?: HevcEncoder
  vaapiDevice?: string
  /** ffmpeg picks whatever decoder the machine has (CUDA, VAAPI, QSV, D3D, ...) and hands frames back to the filters, it falls back to software by itself */
  hwDecode?: boolean
}

type Encoding = NonNullable<ReturnType<typeof encoderArgs>>

// one input per part when parts are joined, each seeks to its own start instead of decoding everything in front of it
function inputArgs(source: string, cut: OptimizeOptions['cut'], ranges: CutRange[], decode: string[]): string[] {
  if (ranges.length > 1) return ranges.flatMap((r) => [...decode, '-ss', String(r.start), '-to', String(r.end), '-i', source])
  return [...(cut ? ['-ss', String(cut.start), '-to', String(cut.end)] : []), ...decode, '-i', source]
}

function videoFilters(info: VideoInfo, options: OptimizeOptions, enc: Encoding | undefined): string[] {
  if (!enc) return []
  const scale = options.scale ? scaleFilter(info, options.scale, options.scale.mode) : null
  // 4:2:0 needs even sides, x265 refuses anything else
  const crop = info.width % 2 || info.height % 2 ? 'crop=trunc(iw/2)*2:trunc(ih/2)*2' : null
  return [fpsFilter(info, options.fps), scale ?? crop, enc.filter].filter((f): f is string => !!f)
}

function joinGraph(count: number, audio: boolean, filters: string[]): string {
  const graph: string[] = []
  const inputs: string[] = []
  for (let i = 0; i < count; i++) {
    graph.push(`[${i}:v:0]setpts=PTS-STARTPTS[v${i}]`)
    inputs.push(`[v${i}]`)
    if (audio) {
      graph.push(`[${i}:a:0]asetpts=PTS-STARTPTS[a${i}]`)
      inputs.push(`[a${i}]`)
    }
  }
  graph.push(`${inputs.join('')}concat=n=${count}:v=1:a=${audio ? 1 : 0}[vj]${audio ? '[aj]' : ''}`)
  graph.push(`[vj]${filters.length > 0 ? filters.join(',') : 'null'}[vout]`)
  return graph.join(';')
}

function mapArgs(options: OptimizeOptions, joinedCount: number, audio: boolean, filters: string[]): string[] {
  if (joinedCount > 1) {
    return ['-filter_complex', joinGraph(joinedCount, audio, filters), '-map', '[vout]', ...(audio ? ['-map', '[aj]'] : []), '-map_metadata', '0']
  }
  return ['-map', '0:v:0', ...(options.removeAudio ? [] : ['-map', '0:a?']), '-map_metadata', '0', ...(filters.length > 0 ? ['-vf', filters.join(',')] : [])]
}

function audioArgs(options: OptimizeOptions, reencodes: boolean): string[] {
  if (options.removeAudio) return ['-an']
  // ffmpeg 8.1 starts the copied audio at the keyframe before the cut and shifts the video by the gap, so a cut re-encodes the sound
  if (reencodes && options.cut) return ['-c:a', 'aac', '-b:a', '192k']
  return ['-c:a', 'copy']
}

export function buildFfmpegArgs({ source, dest, info, options, encoder, vaapiDevice, hwDecode }: BuildArgsInput): string[] {
  const { cut } = options
  const audio = info.hasAudio && !options.removeAudio
  const ranges = cut ? cutRanges(cut) : []
  const enc = encoder ? encoderArgs(encoder, info.bitDepth, vaapiDevice, options.crf) : undefined
  if (ranges.length > 1 && !enc) throw new Error('joining several parts needs an encoder')
  const filters = videoFilters(info, options, enc)
  const mp4Family = /\.(mp4|m4v|mov)$/i.test(dest)

  return [
    '-hide_banner',
    '-nostdin',
    '-y',
    ...(enc ? enc.input : []),
    ...inputArgs(source, cut, ranges, hwDecode && enc ? ['-hwaccel', 'auto'] : []),
    ...mapArgs(options, ranges.length, audio, filters),
    ...(enc
      ? [
          ...enc.output,
          // VAAPI writes the parameter sets into the stream, an hvc1 mp4 says they are not there: the player decodes green and pink
          ...(mp4Family && encoder !== 'hevc_vaapi' ? ['-tag:v', 'hvc1'] : [])
        ]
      : ['-c:v', 'copy']),
    ...audioArgs(options, !!enc),
    ...(mp4Family ? ['-movflags', '+faststart'] : []),
    // by the name ffmpeg takes its iPod muxer, which knows no HEVC
    ...(/\.m4v$/i.test(dest) ? ['-f', 'mp4'] : []),
    '-progress',
    'pipe:1',
    '-nostats',
    dest
  ]
}

export function parseProgressSeconds(chunk: string): number | undefined {
  let seconds: number | undefined
  for (const line of chunk.split('\n')) {
    const m = /^out_time_(?:us|ms)=(\d+)/.exec(line.trim())
    // both keys carry microseconds (out_time_ms is a long-standing misnomer)
    if (m) seconds = Number(m[1]) / 1_000_000
  }
  return seconds
}

export function outputDuration(info: VideoInfo, cut?: { start: number; end: number; more?: CutRange[] }): number {
  if (!cut) return info.duration
  return cutRanges(cut).reduce((sum, r) => sum + rangeLength(r, info.duration), 0)
}
