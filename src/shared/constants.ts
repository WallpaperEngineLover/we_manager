export const WE_APP_ID = 431960

// Spacewar: every account owns it, and Steam doesn't treat it as a game to close on logout
export const STANDALONE_APP_ID = 480

export const DEFAULT_LWE_REPO = 'https://github.com/WallpaperEngineLover/linux-wallpaperengine-kde.git'
export const LWE_RELEASE_REPO = 'WallpaperEngineLover/linux-wallpaperengine-kde'
export const APP_RELEASE_REPO = 'WallpaperEngineLover/we_manager'

export const RECOMMENDED_WEB_FPS = 60

export const DEFAULT_LWE_FPS = 60

export const DEFAULT_ENGINE_VOLUME = 15

export const VIDEO_EXTENSIONS = ['.mp4', '.webm', '.avi', '.mkv', '.mov', '.m4v']
export const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp']

export const withoutDot = (extensions: string[]): string[] => extensions.map((extension) => extension.slice(1))
