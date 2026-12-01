import type { TrimMode, VideoProbe, VideoToolsStatus } from '@shared/video-tools'
import type { OptimizeFormState } from './useOptimizeForm'
import type { optimizePlan, ScaleChoice } from '../../utils/optimizePlan'
import { t } from '../../i18n'
import { CutRow, DownscaleRow, EncoderControls, FpsRow, Row } from './OptimizeRows'

interface Props {
  form: OptimizeFormState
  plan: ReturnType<typeof optimizePlan>
  choices: ScaleChoice[]
  error: string
  probe: VideoProbe | null
  trimMode: TrimMode
  status: VideoToolsStatus | null
}

export default function OptimizeOptionsForm({ form, plan, choices, error, probe, trimMode, status }: Props) {
  const { force, setForce, convert, setConvert, scaleOn, audioOff, setAudioOff, cutOn, setFastCut } = form
  const { info, hevc, fpsActive, copying, reencode, needsEncoder, dropAudio } = plan
  if (!info) return null

  return (
    <>
      {error && <p className="text-xs text-red-400">{error}</p>}

      {hevc && (
        <Row
          label={t('optimize.force')}
          hint={t('optimize.forceHint')}
          on={force}
          onToggle={() => { setForce(!force); if (!force) setFastCut(false) }}
        >
          <p className="text-xs text-amber-300">{t('optimize.forceWarn')}</p>
        </Row>
      )}

      {!hevc && (
        <Row
          label={t('optimize.convert')}
          hint={t('optimize.convertHint')}
          on={reencode}
          onToggle={scaleOn || fpsActive || (cutOn && !copying) ? undefined : () => { setConvert(!convert); if (!convert) setFastCut(false) }}
        />
      )}

      <DownscaleRow form={form} plan={plan} choices={choices} />

      <Row
        label={t('optimize.removeAudio')}
        hint={info.hasAudio ? t('optimize.removeAudioHint') : t('optimize.removeAudioNothing')}
        on={dropAudio}
        onToggle={info.hasAudio ? () => { setAudioOff(!audioOff) } : undefined}
      />

      <FpsRow form={form} plan={plan} />
      <CutRow form={form} plan={plan} probe={probe} trimMode={trimMode} />

      {needsEncoder && status && status.encoders.length > 0 && <EncoderControls form={form} status={status} />}
    </>
  )
}
