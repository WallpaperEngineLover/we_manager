const WLROOTS_STYLE = ['hyprland', 'sway', 'niri', 'river', 'labwc', 'wayfire'] as const
const XDG_NAMES = ['gnome', 'kde', 'cosmic', ...WLROOTS_STYLE] as const

export type DesktopEnvironment = (typeof XDG_NAMES)[number] | 'other'

export function isWlrootsStyle(env: DesktopEnvironment): boolean {
  return WLROOTS_STYLE.some((name) => name === env)
}

export function parseDesktopEnv(
  xdgCurrentDesktop: string | undefined,
  env: Record<string, string | undefined> = {}
): DesktopEnvironment {
  const xdg = (xdgCurrentDesktop ?? '').toLowerCase()
  const named = XDG_NAMES.find((name) => xdg.includes(name))
  if (named) return named
  if (env.HYPRLAND_INSTANCE_SIGNATURE) return 'hyprland'
  if (env.SWAYSOCK) return 'sway'
  if (env.NIRI_SOCKET) return 'niri'
  return 'other'
}

function shellWord(word: string): string {
  return /^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replace(/'/g, `'\\''`)}'`
}

function kdlString(text: string): string {
  return `"${text.replace(/[\\"]/g, '\\$&')}"`
}

export function compositorAutostartLine(env: DesktopEnvironment, launch: string | string[]): string | null {
  if (!isWlrootsStyle(env)) return null
  const words = [...(typeof launch === 'string' ? [launch] : launch), '--minimized']
  const command = words.map(shellWord).join(' ')
  if (env === 'hyprland') return `exec-once = ${command}`
  if (env === 'sway') return `exec ${command}`
  if (env === 'niri') return `spawn-at-startup ${words.map(kdlString).join(' ')}`
  if (env === 'wayfire') return `[autostart]\nwe_manager = ${command}`
  // the others run a shell script, which would wait here
  return `${command} &`
}
