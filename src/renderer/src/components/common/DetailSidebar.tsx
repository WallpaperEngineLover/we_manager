import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import FontNotice from './FontNotice'
import { X, Star, User } from 'lucide-react'
import { isWorkshopId, steamQueryOptions } from '../../utils/steam'
import { WE_TYPES, WE_AGE_RATINGS, canonicalResolutionTag, resolutionsFromTags } from '../../constants/weFilters'
import { formatFileSize } from '../../utils/format'
import { useLweInstalled } from '../../hooks/queries'
import { getPreviewSrc } from '../../utils/preview'
import ActionsSection from './sidebar/ActionsSection'
import AlignmentSection from './sidebar/AlignmentSection'
import AudioReactivitySection from './sidebar/AudioReactivitySection'
import BasicsSection from './sidebar/BasicsSection'
import CustomArgsSection from './sidebar/CustomArgsSection'
import EffectsSection from './sidebar/EffectsSection'
import EngineFlagsSection from './sidebar/EngineFlagsSection'
import ImageAdjustmentsSection from './sidebar/ImageAdjustmentsSection'
import LayersSection from './sidebar/LayersSection'
import PositionSection from './sidebar/PositionSection'
import PropertiesSection from './sidebar/PropertiesSection'
import SceneToggles from './sidebar/SceneToggles'
import SoundTracksSection from './sidebar/SoundTracksSection'
import VideoTrimSection from './sidebar/VideoTrimSection'
import { useSidebarPersist, type SceneSectionProps } from './sidebar/sidebarPersist'
import { videoSegmentsOf } from '@shared/videoTrim'
import CompatSection from './sidebar/CompatSection'
import ThumbnailSection from './sidebar/ThumbnailSection'
import { useDisplayTargets, useScreenAssignments } from '../../hooks/useDisplayTargets'
import ResizableWidth from './ResizableWidth'
import { AdvancedScope } from './Advanced'
import type { ScreenTarget } from '@shared/types'
import { t, formatNumber, tagLabel } from '../../i18n'

const TYPE_TAGS = new Set(WE_TYPES.map((i) => i.tag))
const AGE_TAGS = new Set(WE_AGE_RATINGS.map((i) => i.tag))

function StarRating({ upvotes, downvotes }: { upvotes: number; downvotes: number }) {
  const total = upvotes + downvotes
  if (total === 0) return <p className="text-xs text-gray-600">{t('detail.noRatings')}</p>
  const fraction = upvotes / total
  return (
    <div className="flex items-center gap-2">
      <div className="relative inline-flex">
        <div className="flex gap-0.5 text-gray-700">
          {Array.from({ length: 5 }).map((_, i) => (
            <Star key={i} size={14} fill="currentColor" />
          ))}
        </div>
        <div
          className="absolute inset-0 flex gap-0.5 overflow-hidden text-yellow-400"
          style={{ width: `${fraction * 100}%` }}
        >
          {Array.from({ length: 5 }).map((_, i) => (
            <Star key={i} size={14} fill="currentColor" />
          ))}
        </div>
      </div>
      <span className="text-xs text-gray-500">
        {Math.round(fraction * 100)}% ({formatNumber(total)})
      </span>
    </div>
  )
}

interface DetailSidebarProps {
  id: string
  fallbackTitle: string
  fallbackPreviewUrl?: string
  fallbackTags: string[]
  fallbackAuthorSteamId?: string
  localFileSize?: number
  isSubscribed: boolean
  canPlay: boolean
  onClose: () => void
  onSubscribe: () => void
  onUnsubscribe: () => void | Promise<void>
  onPlay: (screen?: ScreenTarget) => void | Promise<void>
  onBrowseCreator?: (steamId: string) => void
}

export default function DetailSidebar({
  id,
  fallbackTitle,
  fallbackPreviewUrl,
  fallbackTags,
  fallbackAuthorSteamId,
  localFileSize,
  isSubscribed,
  canPlay,
  onClose,
  onSubscribe,
  onUnsubscribe,
  onPlay,
  onBrowseCreator
}: DetailSidebarProps) {
  const workshopId = isWorkshopId(id)
  const queryClient = useQueryClient()
  const lweInstalled = useLweInstalled()

  const { data: item } = useQuery({
    queryKey: ['workshop-detail', id],
    queryFn: () => window.electronAPI.workshop.getItem(id),
    enabled: workshopId,
    staleTime: 10 * 60_000,
    ...steamQueryOptions
  })

  const title = item?.title ?? fallbackTitle
  const tags = item?.tags ?? fallbackTags
  const creatorSteamId = item?.creatorSteamId ?? fallbackAuthorSteamId
  const description = item?.description

  const { data: author } = useQuery({
    queryKey: ['author-info', creatorSteamId],
    queryFn: () => window.electronAPI.steam.getAuthorInfo(creatorSteamId!),
    enabled: !!creatorSteamId,
    staleTime: (query) => (query.state.data ? Infinity : 5 * 60_000),
    refetchInterval: (query) => (query.state.data === null ? 60_000 : false),
    retry: 1,
    retryDelay: 30_000
  })

  const { data: libraryMeta } = useQuery({
    queryKey: ['library', 'item', id],
    queryFn: () => window.electronAPI.library.getOne(id)
  })
  const localPath = libraryMeta?.localPath
  const previewUrl =
    libraryMeta?.customPreview && !libraryMeta.useOriginalPreview
      ? getPreviewSrc(libraryMeta)
      : (item?.previewUrl ?? fallbackPreviewUrl)
  // null (not undefined) = gone from Steam, voting would fail
  const unavailable = !!libraryMeta?.unavailable || item === null

  const { targets, perScreen } = useDisplayTargets()
  const [playScreen, setPlayScreen] = useState<ScreenTarget>('*')
  const assignments = useScreenAssignments().filter((a) => a.wallpaperId === id)
  const currentSpan = assignments.find((a) => a.span)?.span ?? null
  const isActive = assignments.length > 0

  const { data: videoDuration = null } = useQuery({
    queryKey: ['video-duration', localPath],
    queryFn: () => window.electronAPI.lwe.videoDuration(localPath!, libraryMeta?.file),
    enabled: !!localPath && libraryMeta?.type === 'video',
    staleTime: Infinity,
    retry: false
  })

  const { persistAndMaybeRelaunch, persistOnly, previewLive } = useSidebarPersist({ id, localPath, isActive })
  const scene: SceneSectionProps = {
    id,
    meta: libraryMeta,
    localPath,
    lweInstalled,
    live: isActive,
    persist: persistAndMaybeRelaunch,
    preview: previewLive
  }

  const typeTag = tags.find((tag) => TYPE_TAGS.has(tag))
  const ageTag = tags.find((tag) => AGE_TAGS.has(tag))
  const resolutionTags = resolutionsFromTags(tags)
  const genreTags = tags.filter(
    (tag) => tag !== typeTag && tag !== ageTag && !canonicalResolutionTag(tag)
  )
  // the on-disk size is exact, Steam's can differ

  const fileSizeLabel = formatFileSize(libraryMeta?.fileSize ?? item?.fileSize ?? localFileSize)

  return (
    <AdvancedScope.Provider value={id}>
      <ResizableWidth storageKey="we-detail-panel-width" defaultWidth={320} min={280} max={640} edge="left">
      <div className="flex w-full flex-col overflow-y-auto border-l border-fg/5 bg-pane">
        <div className="relative aspect-video shrink-0 overflow-hidden bg-sunken">
          {previewUrl ? (
            <img src={previewUrl} alt={title} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full items-center justify-center text-gray-600">{t('card.noPreview')}</div>
          )}
          <button
            onClick={onClose}
            title={t('common.close')}
            className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
          >
            <X size={14} />
          </button>
        </div>

        <div className="flex flex-col gap-2 p-3">
          <h2 className="text-sm font-semibold text-gray-100">{title}</h2>

          {creatorSteamId && (
            <button
              onClick={() => {
                onBrowseCreator?.(creatorSteamId)
                onClose()
              }}
              disabled={!onBrowseCreator}
              title={onBrowseCreator ? t('detail.browseCreator') : undefined}
              className="flex items-center gap-2 text-left disabled:cursor-default"
            >
              {author?.avatarUrl ? (
                <img src={author.avatarUrl} alt="" className="h-8 w-8 rounded" />
              ) : (
                <div className="flex h-8 w-8 items-center justify-center rounded bg-fg/5 text-gray-500">
                  <User size={14} />
                </div>
              )}
              <span className="text-sm text-accent-300 hover:text-accent-200">
                {author?.name ?? creatorSteamId}
              </span>
            </button>
          )}

          {item && <StarRating upvotes={item.upvotes} downvotes={item.downvotes} />}

          <div className="flex flex-wrap gap-1.5">
            {(typeTag || fileSizeLabel) && (
              <span className="whitespace-nowrap rounded bg-fg/5 px-2 py-1 text-xs text-gray-300">
                {typeTag ? tagLabel(typeTag) : null}
                {fileSizeLabel ? `${typeTag ? ' · ' : ''}${fileSizeLabel}` : ''}
              </span>
            )}
            {genreTags.map((tag) => (
              <span key={tag} className="whitespace-nowrap rounded bg-fg/5 px-2 py-1 text-xs text-gray-400">
                {tagLabel(tag)}
              </span>
            ))}
            {resolutionTags.map((tag) => (
              <span key={tag} className="whitespace-nowrap rounded bg-fg/5 px-2 py-1 text-xs text-gray-400">
                {tagLabel(tag)}
              </span>
            ))}
            {ageTag && (
              <span className="whitespace-nowrap rounded bg-fg/5 px-2 py-1 text-xs text-gray-400">{tagLabel(ageTag)}</span>
            )}
          </div>

          {description && (
            <p className="whitespace-pre-line text-xs text-gray-500">{description}</p>
          )}

          <LayersSection {...scene} />

          <EffectsSection {...scene} />

          {localPath && lweInstalled && libraryMeta?.type === 'scene' && (
            <FontNotice wallpaperPath={localPath} revision={libraryMeta.updatedAt} />
          )}

          <BasicsSection {...scene} />

          <PositionSection {...scene} />

          <AlignmentSection {...scene} />

          {localPath && lweInstalled && libraryMeta?.type === 'video' && (
            <VideoTrimSection
              segments={videoSegmentsOf(libraryMeta)}
              duration={videoDuration}
              live={isActive}
              onCommit={(segments) =>
                persistAndMaybeRelaunch({ videoSegments: segments, videoStart: undefined, videoEnd: undefined })
              }
              onPreview={(segments, seek) => { previewLive({ videoSegments: segments, videoSeek: seek }); }}
            />
          )}

          {localPath && lweInstalled && (libraryMeta?.type === 'scene' || libraryMeta?.type === 'video' || libraryMeta?.type === 'image') && (
            <ImageAdjustmentsSection
              adjustments={libraryMeta.imageAdjustments}
              live={isActive}
              onCommit={(imageAdjustments) => persistAndMaybeRelaunch({ imageAdjustments })}
              onPreview={(imageAdjustments) => { previewLive({ imageAdjustments }); }}
            />
          )}

          <SceneToggles {...scene} />

          <CustomArgsSection {...scene} />

          <PropertiesSection {...scene} />

          <AudioReactivitySection {...scene} />

          <SoundTracksSection {...scene} />

          {libraryMeta && (
            <>
              {lweInstalled && localPath && (
                <EngineFlagsSection
                  flags={libraryMeta.engineFlags}
                  onChange={persistAndMaybeRelaunch}
                />
              )}
              <CompatSection
                wallpaper={libraryMeta}
                canTest={lweInstalled && !!localPath}
                onChange={(compat) => persistOnly({ compat })}
                onTest={() => window.electronAPI.wallpaper.testLaunch(id, perScreen ? playScreen : undefined)}
              />
              <ThumbnailSection
                wallpaper={libraryMeta}
                canGenerate={lweInstalled && !!localPath && libraryMeta.type !== 'application'}
                onUpdated={(updated) => {
                  queryClient.setQueryData(['library', 'item', id], updated)
                  void queryClient.invalidateQueries({ queryKey: ['library'] })
                }}
              />
            </>
          )}

          <ActionsSection
            id={id}
            workshopId={workshopId}
            unavailable={unavailable}
            canPlay={canPlay}
            isSubscribed={isSubscribed}
            creatorSteamId={creatorSteamId}
            meta={libraryMeta}
            localPath={localPath}
            lweInstalled={lweInstalled}
            perScreen={perScreen}
            targets={targets}
            playScreen={playScreen}
            onPlayScreenChange={setPlayScreen}
            currentSpan={currentSpan}
            onPlay={onPlay}
            onSubscribe={onSubscribe}
            onUnsubscribe={onUnsubscribe}
          />
        </div>
      </div>
      </ResizableWidth>
    </AdvancedScope.Provider>
  )
}
