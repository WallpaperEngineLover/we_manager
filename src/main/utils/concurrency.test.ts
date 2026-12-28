import { describe, expect, it, vi } from 'vitest'
import { delayedSave, forEachLimit, serialQueue } from './concurrency'

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

describe('serialQueue', () => {
  it('runs jobs one after another in the order they came', async () => {
    const queue = serialQueue()
    const log: string[] = []
    const job = (name: string, ms: number) => async () => {
      log.push(`${name} start`)
      await sleep(ms)
      log.push(`${name} end`)
      return name
    }
    const results = await Promise.all([queue(job('a', 20)), queue(job('b', 1)), queue(job('c', 1))])
    expect(results).toEqual(['a', 'b', 'c'])
    expect(log).toEqual(['a start', 'a end', 'b start', 'b end', 'c start', 'c end'])
  })

  it('hands a failure to its own caller only', async () => {
    const queue = serialQueue()
    const failing = queue(() => Promise.reject(new Error('boom')))
    const next = queue(() => Promise.resolve('ok'))
    await expect(failing).rejects.toThrow('boom')
    await expect(next).resolves.toBe('ok')
  })

  it('waits the gap after a job before the next one starts, also after a failure', async () => {
    const queue = serialQueue(40)
    const starts: number[] = []
    const t0 = Date.now()
    const first = queue(async () => { starts.push(Date.now() - t0); throw new Error('x') })
    const second = queue(async () => { starts.push(Date.now() - t0) })
    await first.catch(() => undefined)
    await second
    expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(35)
  })
})

describe('delayedSave', () => {
  it('saves once for several changes, at once on a flush, and not without a change', () => {
    vi.useFakeTimers()
    try {
      const save = vi.fn<() => void>()
      const saving = delayedSave(save, 1000)
      saving.flush()
      saving.soon()
      vi.advanceTimersByTime(600)
      saving.soon()
      expect(save).not.toHaveBeenCalled()
      vi.advanceTimersByTime(400)
      expect(save).toHaveBeenCalledTimes(1)
      saving.soon()
      saving.flush()
      vi.advanceTimersByTime(5000)
      expect(save).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('forEachLimit', () => {
  it('never runs more than the limit at once and visits every item', async () => {
    let running = 0
    let peak = 0
    const seen: number[] = []
    await forEachLimit([1, 2, 3, 4, 5, 6], 2, async (n) => {
      running++
      peak = Math.max(peak, running)
      await sleep(5)
      seen.push(n)
      running--
    })
    expect(peak).toBe(2)
    expect(seen.sort()).toEqual([1, 2, 3, 4, 5, 6])
  })
})
