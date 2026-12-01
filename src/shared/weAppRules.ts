import type { AppRule, ScreenTarget } from './types'

// WE's `general.user.apprules` (wallpaper64.exe sub_1401359C0): only rules that mean the same here are taken over;
// the focused/maximized/fullscreen/playingaudio conditions and mute/pause/pauseall actions have no counterpart
export interface WeRuleResolvers {
  wallpaperIdFromPath: (path: string) => string | undefined
  playlistIdByName: (name: string) => string | undefined
  profileIdByName: (name: string) => string | undefined
}

export interface SkippedWeRule {
  executable: string
  reason: 'condition' | 'action' | 'missing' | 'invalid'
}

export type ImportedAppRule = Omit<AppRule, 'id'>

const UNSUPPORTED_CONDITIONS = ['focused', 'maximized', 'fullscreen', 'playingaudio']

type ConvertedAction = { target: ImportedAppRule['action'] } | { reason: SkippedWeRule['reason'] }

function convertAction(record: Record<string, unknown>, resolvers: WeRuleResolvers): ConvertedAction {
  const action = typeof record.action === 'string' ? record.action : ''
  const file = typeof record.file === 'string' ? record.file : ''
  if (action === 'stop') return { target: { type: 'stop' } }
  if (action === 'loadwallpaper') {
    const wallpaperId = resolvers.wallpaperIdFromPath(file)
    return wallpaperId === undefined ? { reason: 'missing' } : { target: { type: 'wallpaper', wallpaperId } }
  }
  if (action === 'loadplaylist') {
    const playlistId = resolvers.playlistIdByName(file)
    return playlistId === undefined ? { reason: 'missing' } : { target: { type: 'playlist', playlistId } }
  }
  if (action === 'loadprofile') {
    const profileId = resolvers.profileIdByName(file)
    return profileId === undefined ? { reason: 'missing' } : { target: { type: 'profile', profileId } }
  }
  return { reason: 'action' }
}

export function convertWeAppRules(
  raw: unknown,
  resolvers: WeRuleResolvers,
  screen: ScreenTarget
): { rules: ImportedAppRule[]; skipped: SkippedWeRule[] } {
  const rules: ImportedAppRule[] = []
  const skipped: SkippedWeRule[] = []
  if (!Array.isArray(raw)) return { rules, skipped }

  for (const entry of raw) {
    const record = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : null
    const executable = typeof record?.executable === 'string' ? record.executable.trim() : ''
    if (!record || !executable) {
      skipped.push({ executable, reason: 'invalid' })
      continue
    }

    // WE reads any other word as "the program is running"
    const condition = typeof record.condition === 'string' ? record.condition : ''
    if (UNSUPPORTED_CONDITIONS.includes(condition)) {
      skipped.push({ executable, reason: 'condition' })
      continue
    }

    const converted = convertAction(record, resolvers)
    if ('reason' in converted) {
      skipped.push({ executable, reason: converted.reason })
      continue
    }

    const program = executable.replace(/\.exe$/i, '')
    rules.push({
      name: program,
      enabled: true,
      condition: { type: 'process', names: [program] },
      action: converted.target,
      screen,
      // WE puts the selection back once no rule matches
      revert: true
    })
  }

  return { rules, skipped }
}
