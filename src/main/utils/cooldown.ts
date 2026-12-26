import { CodedError } from '@shared/ipcError'

export class ThrottledError extends CodedError {
  constructor() {
    super('throttled')
  }
}

export class Cooldown {
  private until = 0
  private lengthMs = 0

  constructor(
    private baseMs: number,
    private maxMs: number
  ) {}

  get active(): boolean {
    return Date.now() < this.until
  }

  get seconds(): number {
    return Math.round(this.lengthMs / 1000)
  }

  refuseThrottled(res: Response): void {
    if (res.status !== 429) return
    const retryAfter = Number(res.headers.get('retry-after'))
    this.lengthMs = Math.min(retryAfter > 0 ? retryAfter * 1000 : this.lengthMs * 2 || this.baseMs, this.maxMs)
    this.until = Date.now() + this.lengthMs
    throw new ThrottledError()
  }

  succeeded(): void {
    this.lengthMs = 0
  }
}
