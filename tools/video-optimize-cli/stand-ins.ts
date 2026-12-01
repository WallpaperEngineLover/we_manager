/**
 * The modules of video-tools.service.ts that need Electron or the wallpaper library, and the stand-in (in stubs/) the headless CLI bundles
 * instead. Keys are paths below the repository root without the extension.
 */
export const replaced: Record<string, string> = {
  'src/main/services/library.service': 'library.service.ts',
  'src/main/services/display.service': 'display.service.ts',
  'src/main/services/config.service': 'config.service.ts',
  'src/main/utils/paths': 'paths.ts',
  'src/main/utils/videoDurationCache': 'videoDurationCache.ts',
  'src/main/i18n': 'i18n.ts'
}
