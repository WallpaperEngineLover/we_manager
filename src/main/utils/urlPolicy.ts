import * as path from 'path'
import { isInsideDir } from './contained'

const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'steam:', 'mailto:'])

export function isSafeExternalUrl(url: string): boolean {
  try {
    return EXTERNAL_PROTOCOLS.has(new URL(url).protocol)
  } catch {
    return false
  }
}

export const workshopPageUrl = (id: string | bigint): string => `https://steamcommunity.com/sharedfiles/filedetails/?id=${id}`

function steamWebUrl(url: string): string | null {
  const [, page, id] = /^steam:\/\/url\/(CommunityFilePage|SteamIDPage)\/(\d+)\/?$/.exec(url) ?? []
  if (!id) return null
  return page === 'SteamIDPage' ? `https://steamcommunity.com/profiles/${id}` : workshopPageUrl(id)
}

/** What the desktop's opener gets for a link. A steam:// one would start the client, so while Steam is blocked it is the web page or nothing */
export function externalTarget(url: string, steamBlocked: boolean): string | null {
  if (!isSafeExternalUrl(url)) return null
  const { protocol, href } = new URL(url)
  return steamBlocked && protocol === 'steam:' ? steamWebUrl(href) : url
}

export function isAppUrl(url: string, appUrl: string): boolean {
  try {
    const target = new URL(url)
    const app = new URL(appUrl)
    if (target.protocol !== app.protocol) return false
    return app.protocol === 'file:' ? target.pathname === app.pathname : target.origin === app.origin
  } catch {
    return false
  }
}

const MEDIA_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.avif', '.apng', '.mp4', '.webm'])

/**
 * wallpaper:// serves previews: an image or video inside the library, backup and thumbnail folders. A project.json can
 * name any path as its preview, and the renderer reads these as bytes
 */
export function isServablePreview(filePath: string, roots: readonly string[]): boolean {
  if (!path.isAbsolute(filePath) || filePath.includes('\0')) return false
  const resolved = path.resolve(filePath)
  if (!MEDIA_EXTENSIONS.has(path.extname(resolved).toLowerCase())) return false

  return roots.some((root) => isInsideDir(root, resolved))
}
