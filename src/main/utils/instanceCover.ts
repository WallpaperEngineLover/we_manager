export function instanceDrawingOn<T extends { screen: string; span?: readonly string[] | null }>(
  instances: readonly T[],
  screen: string
): T | undefined {
  return instances.find((i) => i.screen === screen) ?? instances.find((i) => i.span?.includes(screen))
}
