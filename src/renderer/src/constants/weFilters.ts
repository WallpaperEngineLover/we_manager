export {
  WE_RESOLUTION_GROUPS,
  ALL_RESOLUTION_TAGS,
  canonicalResolutionTag,
  resolutionsFromTags,
  setGroupSelected,
  migrateResolutionSelection,
  savedResolutions
} from '@shared/resolutions'

export const WE_SHOW_ONLY: string[] = [
  'Approved', 'Audio responsive', '3D', 'Customizable', 'Puppet Warp', 'HDR', 'Media Integration', 'User Shortcut',
  'Video Texture', 'Asset Pack', 'Verified', 'Multi-monitor optimized'
]

export const WE_TYPES: string[] = ['Scene', 'Video', 'Web', 'Application', 'Preset', 'Asset']

export const WE_ASSET_TYPES: string[] = [
  'Particle', 'Image', 'Sound', 'Model', 'Text', 'Sprite', 'Fullscreen', 'Composite', 'Script', 'Effect',
  'Scripted Layer'
]

export const WE_ASSET_GENRES: string[] = [
  'Audio Visualizer', 'Background', 'Character', 'Clock', 'Fire', 'Interactive', 'Magic', 'Post Processing', 'Smoke',
  'Space'
]

export const WE_SCRIPT_TYPES: string[] = [
  'Boolean', 'Number', 'Vec2', 'Vec3', 'Vec4', 'String', 'No Animation', 'Oversized'
]

export const WE_AGE_RATINGS: string[] = ['Everyone', 'Questionable', 'Mature']

// Local library only: items whose downloaded project.json never had a rating set.
// Not a real Steam Workshop tag, so it can't be used to filter the live workshop query.
export const WE_LIBRARY_AGE_RATINGS: string[] = [...WE_AGE_RATINGS, 'Uncategorized']

export const WE_GENRES: string[] = [
  'Abstract', 'Animal', 'Anime', 'Cartoon', 'CGI', 'Cyberpunk', 'Fantasy', 'Game', 'Girls', 'Guys', 'Landscape',
  'Medieval', 'Memes', 'MMD', 'Music', 'Nature', 'Pixel art', 'Relaxing', 'Retro', 'Sci-Fi', 'Sports', 'Technology',
  'Television', 'Vehicle', 'Unspecified Genre'
]

export function migrateTagSelection(selected: unknown, options: string[]): string[] {
  if (!Array.isArray(selected)) return []
  const known = new Map(options.map((tag) => [tag.toLowerCase(), tag]))
  return selected.flatMap((tag) => {
    const match = typeof tag === 'string' ? known.get(tag.toLowerCase()) : undefined
    return match ? [match] : []
  })
}
