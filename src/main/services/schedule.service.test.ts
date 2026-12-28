import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  data: { rules: [] as unknown[], lastTick: null as number | null },
  runAction: vi.fn<(action: unknown, screen: string) => Promise<void>>(() => Promise.resolve()),
  notify: vi.fn<(channel: string, name: string) => void>(),
  setBusy: vi.fn<(name: string, source: unknown) => void>(),
  desktopDark: null as boolean | null,
  refresh: vi.fn<(maxAgeMs?: number) => Promise<void>>(() => Promise.resolve()),
  theme: { shouldUseDarkColors: false, handler: null as null | (() => void) }
}))

vi.mock('../utils/safeStore', () => ({
  openStore: () => ({ get: (k: 'rules' | 'lastTick') => m.data[k], set: (k: 'rules' | 'lastTick', v: never) => { m.data[k] = v } })
}))
vi.mock('electron', () => ({
  nativeTheme: {
    get shouldUseDarkColors() { return m.theme.shouldUseDarkColors },
    on: (_e: string, cb: () => void) => { m.theme.handler = cb }
  }
}))
vi.mock('../utils/platform', () => ({ desktopPrefersDark: () => m.desktopDark, refreshDesktopTheme: m.refresh }))
vi.mock('./display.service', () => ({ setBusyWallpaperSource: m.setBusy }))
vi.mock('./rule-actions.service', () => ({ runAction: m.runAction, runningWallpaperIds: () => [] }))
vi.mock('../utils/notifyWindow', () => ({ sendToRenderer: m.notify }))

const schedule = await import('./schedule.service')

const at = (hour: number, minute = 0, day = 1) => new Date(2026, 0, day, hour, minute).getTime()
const rule = (extra: Record<string, unknown> = {}) => ({
  name: 'Morning', enabled: true, trigger: { type: 'time', time: '08:00', days: [] }, action: { type: 'stop' }, screen: '*', ...extra
})

beforeEach(() => {
  vi.clearAllMocks()
  m.data.rules = []
  m.data.lastTick = null
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('rules', () => {
  it('saves a new rule with an id and replaces an existing one', () => {
    const saved = schedule.saveScheduleRule(rule() as never)
    expect(saved.id).toBeTruthy()
    schedule.saveScheduleRule({ ...saved, name: 'Renamed' })
    expect(schedule.getScheduleRules()).toHaveLength(1)
    expect(schedule.getScheduleRules()[0].name).toBe('Renamed')
    schedule.deleteScheduleRule(saved.id)
    expect(schedule.getScheduleRules()).toEqual([])
  })

  it('runs a rule and tells the window', async () => {
    const saved = schedule.saveScheduleRule(rule() as never)
    await schedule.runRule(saved)
    expect(m.runAction).toHaveBeenCalledWith({ type: 'stop' }, '*')
    expect(m.notify).toHaveBeenCalledWith(expect.any(String), 'Morning')
  })
})

describe('catching up', () => {
  it('keeps no time without a time rule, and a first one does not catch up on what was before it', () => {
    m.data.lastTick = at(1)
    schedule.saveScheduleRule(rule({ trigger: { type: 'theme', theme: 'dark' } }) as never)
    m.data.lastTick = at(1)
    schedule.takeCatchUp(at(9))
    expect(m.data.lastTick).toBe(at(1))
    vi.useFakeTimers({ now: at(9) })
    schedule.saveScheduleRule(rule() as never)
    vi.useRealTimers()
    expect(schedule.takeCatchUp(at(10))).toEqual([])
    expect(schedule.takeCatchUp(at(9, 0, 2))).toHaveLength(1)
  })

  it('has nothing to run the first time and remembers the time', () => {
    schedule.saveScheduleRule(rule() as never)
    expect(schedule.takeCatchUp(at(7))).toEqual([])
    expect(m.data.lastTick).toBe(at(7))
  })

  it('returns the rules that came due since the last check', () => {
    schedule.saveScheduleRule(rule() as never)
    schedule.takeCatchUp(at(7))
    expect(schedule.takeCatchUp(at(9)).map((r) => r.name)).toEqual(['Morning'])
    expect(schedule.takeCatchUp(at(10))).toEqual([])
  })

  it('skips disabled rules and does not go back in time', () => {
    schedule.saveScheduleRule(rule({ enabled: false }) as never)
    schedule.takeCatchUp(at(7))
    expect(schedule.takeCatchUp(at(9))).toEqual([])
    m.data.lastTick = at(12)
    expect(schedule.takeCatchUp(at(9))).toEqual([])
  })

  it('only looks back a week', () => {
    schedule.saveScheduleRule(rule({ trigger: { type: 'time', time: '08:00', days: [] } }) as never)
    m.data.lastTick = at(7, 0, 1)
    const due = schedule.takeCatchUp(new Date(2026, 1, 20, 9).getTime())
    expect(due).toHaveLength(1)
  })
})

describe('initSchedule', () => {
  it('runs the catch-up rules, ticks on a timer and follows theme rules', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(at(9))
    const saved = schedule.saveScheduleRule(rule() as never)
    schedule.saveScheduleRule(rule({ name: 'Dark', trigger: { type: 'theme', theme: 'dark' } }) as never)
    m.data.lastTick = at(7)
    schedule.initSchedule([saved])
    await vi.advanceTimersByTimeAsync(0)
    expect(m.setBusy).toHaveBeenCalledWith('schedule', expect.any(Function))
    expect(m.runAction).toHaveBeenCalledTimes(1)

    m.runAction.mockClear()
    vi.setSystemTime(at(9, 1))
    await vi.advanceTimersByTimeAsync(30_000)
    expect(m.data.lastTick).toBeGreaterThan(at(9))

    m.theme.shouldUseDarkColors = true
    m.theme.handler!()
    await vi.advanceTimersByTimeAsync(0)
    expect(m.runAction).toHaveBeenCalledWith({ type: 'stop' }, '*')
    m.runAction.mockClear()
    m.theme.handler!()
    await vi.advanceTimersByTimeAsync(0)
    expect(m.runAction).not.toHaveBeenCalled()
    vi.useRealTimers()
  })

  it('keeps going when one rule fails', async () => {
    const a = schedule.saveScheduleRule(rule({ name: 'A' }) as never)
    const b = schedule.saveScheduleRule(rule({ name: 'B' }) as never)
    m.runAction.mockRejectedValueOnce(new Error('x'))
    vi.useFakeTimers()
    schedule.initSchedule([a, b])
    await vi.advanceTimersByTimeAsync(0)
    expect(m.runAction).toHaveBeenCalledTimes(2)
    expect(m.notify).toHaveBeenCalledWith(expect.any(String), 'B')
    vi.useRealTimers()
  })

  it('follows the desktop when the app has a theme of its own', async () => {
    vi.useFakeTimers()
    vi.resetModules()
    const fresh = await import('./schedule.service')
    m.desktopDark = false
    fresh.saveScheduleRule(rule({ name: 'Dark', trigger: { type: 'theme', theme: 'dark' } }) as never)
    fresh.initSchedule([])
    await vi.advanceTimersByTimeAsync(30_000)
    expect(m.runAction).not.toHaveBeenCalled()
    m.desktopDark = true
    await vi.advanceTimersByTimeAsync(30_000)
    expect(m.runAction).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(m.runAction).toHaveBeenCalledTimes(1)
    m.desktopDark = null
    vi.useRealTimers()
  })

  it('waits for the answer of the desktop before it compares, and asks only for a theme rule', async () => {
    vi.useFakeTimers()
    vi.resetModules()
    const fresh = await import('./schedule.service')
    m.desktopDark = false
    fresh.initSchedule([])
    await vi.advanceTimersByTimeAsync(30_000)
    expect(m.refresh).not.toHaveBeenCalled()

    fresh.saveScheduleRule(rule({ name: 'Dark', trigger: { type: 'theme', theme: 'dark' } }) as never)
    await vi.advanceTimersByTimeAsync(30_000)
    let answer = (): void => {}
    m.refresh.mockReturnValueOnce(new Promise((resolve) => { answer = resolve }))
    m.theme.handler!()
    expect(m.refresh).toHaveBeenLastCalledWith(0)
    m.desktopDark = true
    await vi.advanceTimersByTimeAsync(0)
    expect(m.runAction).not.toHaveBeenCalled()
    answer()
    await vi.advanceTimersByTimeAsync(0)
    expect(m.runAction).toHaveBeenCalledTimes(1)
    m.desktopDark = null
    vi.useRealTimers()
  })

  it('does not take the first answer of a slow portal for a change', async () => {
    vi.useFakeTimers()
    vi.resetModules()
    const fresh = await import('./schedule.service')
    m.desktopDark = null
    m.theme.shouldUseDarkColors = true
    fresh.saveScheduleRule(rule({ name: 'Light', trigger: { type: 'theme', theme: 'light' } }) as never)
    fresh.initSchedule([])
    m.desktopDark = false
    await vi.advanceTimersByTimeAsync(60_000)
    expect(m.runAction).not.toHaveBeenCalled()
    m.desktopDark = true
    await vi.advanceTimersByTimeAsync(30_000)
    m.desktopDark = false
    await vi.advanceTimersByTimeAsync(30_000)
    expect(m.runAction).toHaveBeenCalledTimes(1)
    m.desktopDark = null
    m.theme.shouldUseDarkColors = false
    vi.useRealTimers()
  })
})
