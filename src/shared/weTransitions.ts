export const WE_TRANSITIONS = [
  { id: 0, name: 'fade', label: 'Fade' },
  { id: 1, name: 'mosaic', label: 'Mosaic' },
  { id: 2, name: 'diffuse', label: 'Diffuse' },
  { id: 3, name: 'slide-horizontal', label: 'Horizontal slide' },
  { id: 4, name: 'slide-vertical', label: 'Vertical slide' },
  { id: 5, name: 'fade-horizontal', label: 'Horizontal fade' },
  { id: 6, name: 'fade-vertical', label: 'Vertical fade' },
  { id: 7, name: 'cloud-blend', label: 'Cloud blend' },
  { id: 8, name: 'burnt-paper', label: 'Burnt paper' },
  { id: 9, name: 'circular-blend', label: 'Circular blend' },
  { id: 10, name: 'zipper', label: 'Zipper' },
  { id: 11, name: 'door', label: 'Door' },
  { id: 12, name: 'lines', label: 'Lines' },
  { id: 13, name: 'zoom', label: 'Zoom' },
  { id: 14, name: 'drip-vertical', label: 'Vertical drip' },
  { id: 15, name: 'pixelate', label: 'Pixelate' },
  { id: 16, name: 'bricks', label: 'Bricks' },
  { id: 17, name: 'paint', label: 'Paint' },
  { id: 18, name: 'fade-to-black', label: 'Fade to black' },
  { id: 19, name: 'twister', label: 'Twister' },
  { id: 20, name: 'black-hole', label: 'Black hole' },
  { id: 21, name: 'crt', label: 'CRT' },
  { id: 22, name: 'radial-wipe', label: 'Radial wipe' },
  { id: 23, name: 'glass-shatter', label: 'Glass shatter' },
  { id: 24, name: 'bullets', label: 'Bullets' },
  { id: 25, name: 'ice', label: 'Ice' },
  { id: 26, name: 'boilover', label: 'Boilover' }
] as const

 type WeTransitionName = (typeof WE_TRANSITIONS)[number]['name']
const WE_RANDOM_TRANSITION = 'we-random'
export type WeTransitionMode = `we-${WeTransitionName}` | typeof WE_RANDOM_TRANSITION

export function isWeTransition(mode: string | undefined): mode is WeTransitionMode {
  return mode === WE_RANDOM_TRANSITION || (mode !== undefined && WE_TRANSITIONS.some((entry) => `we-${entry.name}` === mode))
}
