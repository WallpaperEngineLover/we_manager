import { setTimeout as sleep } from 'timers/promises'

export async function forEachLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < items.length) await fn(items[next++])
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
}

/**
 * Runs the jobs one after another, a failed job does not stop the ones behind it.
 * `gapMs` is a pause after every job, for services that drop overlapping calls
 */
export function serialQueue(gapMs = 0): <T>(job: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve()
  return (job) => {
    const result = tail.then(job)
    const pause = () => (gapMs > 0 ? sleep(gapMs) : undefined)
    tail = result.then(pause, pause)
    return result
  }
}

export function delayedSave(save: () => void, delayMs: number): { soon: () => void; flush: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined
  const flush = (): void => {
    if (timer === undefined) return
    clearTimeout(timer)
    timer = undefined
    save()
  }
  return { soon: () => { timer ??= setTimeout(flush, delayMs) }, flush }
}

export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { reject(new Error(`${label} timed out after ${ms}ms`)); }, ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err: unknown) => {
        clearTimeout(timer)
        reject(err instanceof Error ? err : new Error(String(err)))
      }
    )
  })
}
