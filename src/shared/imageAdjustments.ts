/**
 * Wallpaper Engine's per-wallpaper image settings (its properties panel: image filter, color options, flip), in its
 * slider units: brightness/contrast/saturation/hue 0-100 with 50 leaving the image as is, filter strength 0-100.
 * Scene, video and picture wallpapers (a picture was a scene in WE, the engine filters still images in its output pass).
 */
export interface ImageAdjustments {
  filter?: string
  filterStrength?: number
  colorEnabled?: boolean
  brightness?: number
  contrast?: number
  saturation?: number
  hue?: number
  flip?: boolean
}

export const NEUTRAL_COLOR_VALUE = 50

export const IMAGE_FILTERS: { value: string; label: string }[] = [
  { value: 'k23_b', label: 'Vibrant Contrast' },
  { value: 'lutx32_adventure', label: 'Vibrant Darkness' },
  { value: 'lutx32_coloration', label: 'Color Boost' },
  { value: 'simple_film', label: 'Shadow Boost' },
  { value: 'lutx32_bluenavy', label: 'Moon Light' },
  { value: '80s_post-apocalyptic_action', label: 'Late Night' },
  { value: 'desert_4', label: 'Desert' },
  { value: 'desperado', label: 'Midday Sun' },
  { value: 'lutx32_dusk', label: 'Sunrise' },
  { value: 'lutx32_honeyb', label: 'Honey' },
  { value: 'lutx32_sandyskyd', label: 'Autumn' },
  { value: 'lutx32_slate', label: 'Sepia Modern' },
  { value: 'lutx32_westernf', label: 'Western' },
  { value: 'setting_sun', label: 'Sunset' },
  { value: 'tower', label: 'Color Crush' },
  { value: 'lutx32_amber', label: 'Amber' },
  { value: 'aliens_2', label: 'Toxic Green' },
  { value: 'lutx32_daisy', label: 'Daisy' },
  { value: 'lutx32_emeraldd', label: 'Emerald' },
  { value: 'lutx32_ferne', label: 'Overcast' },
  { value: 'lutx32_backsea', label: 'Blueshift' },
  { value: 'lutx32_beach', label: 'Beach' },
  { value: 'lutx32_studio', label: 'Studio Lighting' },
  { value: 'sharp_wasteland', label: 'Wasteland' },
  { value: 'gamebob_2', label: 'Retro Handheld' }
]

export function hasImageAdjustments(adjustments: ImageAdjustments | undefined): boolean {
  return Object.values(adjustments ?? {}).some((v) => v !== undefined)
}

const onOff = (on: boolean | undefined) => (on === undefined ? undefined : on ? 'on' : 'off')

function adjustmentValues(adjustments: ImageAdjustments | undefined): [string, string][] {
  const a = adjustments ?? {}
  // the sliders turn the color options on by themselves, so the switch goes last to be able to turn them off
  const values: [string, string | number | undefined][] = [
    ['image-filter', a.filter === '' ? 'none' : a.filter],
    ['image-filter-strength', a.filterStrength],
    ['brightness', a.brightness],
    ['contrast', a.contrast],
    ['saturation', a.saturation],
    ['hue', a.hue],
    ['color-options', onOff(a.colorEnabled)],
    ['flip', onOff(a.flip)]
  ]
  return values.flatMap(([name, value]) => (value === undefined ? [] : [[name, String(value)]]))
}

export function imageAdjustmentArgs(adjustments: ImageAdjustments | undefined): string[] {
  return adjustmentValues(adjustments).flatMap(([name, value]) => [`--${name}`, value])
}

export function imageAdjustmentLines(adjustments: ImageAdjustments | undefined): string[] {
  return adjustmentValues(adjustments).map(([name, value]) => `${name}=${value}`)
}
