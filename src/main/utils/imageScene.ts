import type { ImageHeader } from './imageHeader'
import { u32, writePkg } from './pkg'

/** The layout Wallpaper Engine's editor gives a picture: a 2D scene with one image layer, packed into scene.pkg */

export const MAX_TEXTURE_SIZE = 16384

const LAYER = 'picture'
const FREE_IMAGE_FORMAT = { jpeg: 2, png: 13 } as const
const TEXTURE_CLAMP_UVS = 2

const cString = (value: string): Buffer => Buffer.from(`${value}\0`, 'latin1')

const powerOfTwo = (value: number): number => 2 ** Math.ceil(Math.log2(Math.max(1, value)))

/** TEXV0005 with the png or jpeg file embedded as it is */
function imageTexture(header: ImageHeader, bytes: Buffer): Buffer {
  const { width, height } = header
  return Buffer.concat([
    cString('TEXV0005'),
    cString('TEXI0001'),
    ...[0, TEXTURE_CLAMP_UVS, powerOfTwo(width), powerOfTwo(height), width, height, 0xff000000].map(u32),
    cString('TEXB0003'),
    ...[1, FREE_IMAGE_FORMAT[header.format], 1, width, height, 0, 0, bytes.length].map(u32),
    bytes
  ])
}

const numbers = (...values: number[]): string => values.map((value) => value.toFixed(5)).join(' ')

// the keys the editors give a new 2D scene, with a black background
function scene(width: number, height: number): Record<string, unknown> {
  return {
    camera: { center: numbers(0, 0, -1), eye: numbers(0, 0, 0), up: numbers(0, 1, 0) },
    general: {
      ambientcolor: numbers(0.3, 0.3, 0.3),
      // a scene without this key is bloomed
      bloom: false,
      bloomhdrfeather: 0.1,
      bloomhdriterations: 8,
      bloomhdrscatter: 1.619,
      bloomhdrstrength: 2,
      bloomhdrthreshold: 1,
      bloomstrength: 2,
      bloomthreshold: 0.65,
      bloomtint: numbers(1, 1, 1),
      camerafade: true,
      cameraparallax: false,
      cameraparallaxamount: 0.5,
      cameraparallaxdelay: 0.1,
      cameraparallaxmouseinfluence: 0.5,
      camerashake: false,
      camerashakeamplitude: 0.5,
      camerashakeroughness: 1,
      camerashakespeed: 3,
      clearcolor: numbers(0, 0, 0),
      clearenabled: true,
      farz: 10000,
      fov: 50,
      gravitydirection: numbers(0, -1, 0),
      gravitystrength: 1,
      hdr: false,
      nearz: 0.01,
      orthogonalprojection: { height, width },
      perspectiveoverridefov: 90,
      skylightcolor: numbers(0.3, 0.3, 0.3),
      winddirection: '0.70700 0.70700 0.00000',
      windenabled: false,
      windstrength: 1,
      zoom: 1
    },
    objects: [
      {
        angles: numbers(0, 0, 0),
        id: 1,
        image: `models/${LAYER}.json`,
        name: LAYER,
        origin: numbers(width / 2, height / 2, 0),
        scale: numbers(1, 1, 1),
        size: `${numbers(width)} ${numbers(height)}`,
        visible: true
      }
    ],
    version: 5
  }
}

const json = (value: unknown): Buffer => Buffer.from(JSON.stringify(value, null, '\t'))

export function imageScenePackage(header: ImageHeader, bytes: Buffer): Buffer {
  const material = {
    passes: [
      {
        blending: 'translucent',
        combos: { VERSION: 2 },
        cullmode: 'nocull',
        depthtest: 'disabled',
        depthwrite: 'disabled',
        shader: 'genericimage2',
        textures: [LAYER]
      }
    ]
  }
  return writePkg([
    ['scene.json', json(scene(header.width, header.height))],
    [`models/${LAYER}.json`, json({ autosize: true, material: `materials/${LAYER}.json` })],
    [`materials/${LAYER}.json`, json(material)],
    [`materials/${LAYER}.tex`, imageTexture(header, bytes)]
  ])
}
