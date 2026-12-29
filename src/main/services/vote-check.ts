import { setTimeout as sleep } from 'timers/promises'
import { openCacheStore } from '../utils/safeStore'

const MINUTE_MS = 60 * 1000
const HOUR_MS = 60 * MINUTE_MS
// Steam can show a vote at first and drop it later, so one early look is not enough
const CHECK_AGES_MS = [15 * MINUTE_MS, HOUR_MS, 24 * HOUR_MS]
const RETRY_MS = 30 * MINUTE_MS
const GIVE_UP_MS = 72 * HOUR_MS
const PACING_MS = 150

interface VoteCheck {
  up: boolean
  at: number
  due: number
  accountId: number
}

export interface UserVote {
  votedUp: boolean
  votedDown: boolean
}

export interface LostVote {
  id: string
  up: boolean
  ageMs: number
}

export class VoteChecks {
  private store = openCacheStore<{ checks: Record<string, VoteCheck> }>({ name: 'vote-checks', defaults: { checks: {} } })
  private checks = new Map(Object.entries(this.store.get('checks')))
  private running = false

  constructor(
    private steam: {
      canCheck: () => Promise<boolean>
      getAccountId: () => Promise<number>
      getVote: (id: string) => Promise<UserVote | null>
    },
    private onLost: (lost: LostVote[]) => void
  ) {}

  add(id: string, up: boolean, accountId: number): void {
    const at = Date.now()
    this.checks.set(id, { up, at, due: at + CHECK_AGES_MS[0], accountId })
    this.save()
  }

  // Steam has a vote on it now, whatever a run under way read before
  recheck(id: string): void {
    const check = this.checks.get(id)
    if (check) this.checks.set(id, { ...check })
  }

  async run(): Promise<void> {
    if (this.running) return
    const due = new Map([...this.checks].filter(([, check]) => check.due <= Date.now()))
    if (due.size === 0) return
    this.running = true
    try {
      if (await this.steam.canCheck()) await this.look(due, await this.steam.getAccountId())
    } finally {
      this.running = false
    }
  }

  private async look(due: Map<string, VoteCheck>, accountId: number): Promise<void> {
    const lost: LostVote[] = []
    try {
      for (const [id, check] of due) {
        if (check.accountId !== accountId) {
          this.retryLater(id, check)
          continue
        }
        const vote = await this.steam.getVote(id)
        // voted again or seen meanwhile
        if (this.checks.get(id) !== check) continue
        if (!vote) {
          if (!(await this.steam.canCheck())) break
          this.retryLater(id, check)
        } else if (check.up ? vote.votedUp : vote.votedDown) {
          this.scheduleNext(id, check)
        } else if (vote.votedUp || vote.votedDown) {
          // the opposite vote is the user's own change on the website
          this.checks.delete(id)
        } else {
          lost.push({ id, up: check.up, ageMs: Date.now() - check.at })
        }
        await sleep(PACING_MS)
      }
    } finally {
      // a long run leaves time to vote again on what was found first
      const gone = lost.filter(({ id }) => this.checks.get(id) === due.get(id))
      for (const { id } of gone) this.checks.delete(id)
      this.save()
      if (gone.length > 0) this.onLost(gone)
    }
  }

  private scheduleNext(id: string, check: VoteCheck): void {
    const age = CHECK_AGES_MS.find((ms) => check.at + ms > Date.now())
    if (age === undefined) this.checks.delete(id)
    else check.due = check.at + age
  }

  private retryLater(id: string, check: VoteCheck): void {
    check.due = Date.now() + RETRY_MS
    if (Date.now() - check.at > GIVE_UP_MS && this.checks.get(id) === check) this.checks.delete(id)
  }

  private save(): void {
    this.store.set('checks', Object.fromEntries(this.checks))
  }
}
