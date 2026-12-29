import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('timers/promises', () => ({ setTimeout: () => Promise.resolve() }))
const saved = vi.hoisted(() => ({ checks: {} as Record<string, unknown>, writes: 0 }))
vi.mock('../utils/safeStore', () => ({
  openCacheStore: () => ({ get: () => structuredClone(saved.checks), set: (_key: string, value: Record<string, unknown>) => { saved.writes++; saved.checks = structuredClone(value) } })
}))

import { VoteChecks, type LostVote, type UserVote } from './vote-check'

const MINUTE = 60_000
const UP = { votedUp: true, votedDown: false }
const DOWN = { votedUp: false, votedDown: true }
const NONE = { votedUp: false, votedDown: false }

let vote: UserVote | null
let online: boolean
let accountId: number
let lost: LostVote[]
const getVote = vi.fn<(id: string) => Promise<UserVote | null>>(() => Promise.resolve(vote))

function open(): VoteChecks {
  return new VoteChecks(
    { canCheck: () => Promise.resolve(online), getAccountId: () => Promise.resolve(accountId), getVote },
    (found) => { lost.push(...found) }
  )
}

async function after(checks: VoteChecks, minutes: number): Promise<void> {
  vi.setSystemTime(Date.now() + minutes * MINUTE)
  await checks.run()
}

beforeEach(() => {
  vi.useFakeTimers()
  getVote.mockClear()
  saved.checks = {}
  vote = UP
  online = true
  accountId = 7
  lost = []
})
afterEach(() => { vi.useRealTimers() })

it('finds a like that was there at first and is gone an hour later', async () => {
  const checks = open()
  checks.add('1', true, 7)
  await after(checks, 5)
  expect(getVote).not.toHaveBeenCalled()
  await after(checks, 11)
  expect(getVote).toHaveBeenCalledTimes(1)
  expect(lost).toEqual([])
  vote = NONE
  await after(checks, 45)
  expect(lost).toEqual([{ id: '1', up: true, ageMs: 61 * MINUTE }])
  expect(saved.checks).toEqual({})
})

it('leaves out a vote that was cast again while the rest was checked', async () => {
  const checks = open()
  checks.add('1', true, 7)
  checks.add('2', true, 7)
  vote = NONE
  getVote.mockImplementationOnce(() => Promise.resolve(NONE)).mockImplementationOnce(() => {
    checks.add('1', true, 7)
    return Promise.resolve(NONE)
  })
  await after(checks, 16)
  expect(lost.map((l) => l.id)).toEqual(['2'])
  expect(Object.keys(saved.checks)).toEqual(['1'])
})

it('looks again at a vote that was seen after the run found it lost', async () => {
  const checks = open()
  checks.add('1', true, 7)
  checks.add('2', true, 7)
  vote = NONE
  getVote.mockImplementationOnce(() => Promise.resolve(NONE)).mockImplementationOnce(() => {
    checks.recheck('1')
    return Promise.resolve(NONE)
  })
  await after(checks, 16)
  expect(lost.map((l) => l.id)).toEqual(['2'])
  vote = UP
  await after(checks, 1)
  expect(getVote).toHaveBeenLastCalledWith('1')
  expect(lost.map((l) => l.id)).toEqual(['2'])
})

it('is done with a vote that is still there after a day', async () => {
  const checks = open()
  checks.add('1', false, 7)
  vote = DOWN
  for (const minutes of [16, 60, 24 * 60]) await after(checks, minutes)
  expect(getVote).toHaveBeenCalledTimes(3)
  expect(lost).toEqual([])
  expect(saved.checks).toEqual({})
})

it('does not report a vote the user turned around on the website', async () => {
  const checks = open()
  checks.add('1', true, 7)
  vote = DOWN
  await after(checks, 16)
  expect(lost).toEqual([])
  expect(saved.checks).toEqual({})
})

it('keeps waiting without Steam, for another account and across a restart', async () => {
  open().add('1', true, 7)
  const checks = open()
  vote = NONE
  online = false
  await after(checks, 16)
  online = true
  accountId = 8
  await after(checks, 1)
  expect(getVote).not.toHaveBeenCalled()
  accountId = 7
  await after(checks, 31)
  expect(lost.map((l) => l.id)).toEqual(['1'])
})

it('keeps a new vote on an item whose old check ran out for another account', async () => {
  const checks = open()
  checks.add('2', true, 8)
  checks.add('1', true, 7)
  accountId = 8
  getVote.mockImplementationOnce(() => {
    checks.add('1', true, 8)
    return Promise.resolve(UP)
  })
  await after(checks, 73 * 60)
  expect(Object.keys(saved.checks)).toEqual(['1'])
})

it('writes nothing while it waits for Steam', async () => {
  const checks = open()
  checks.add('1', true, 7)
  online = false
  saved.writes = 0
  for (let i = 0; i < 5; i++) await after(checks, 16)
  expect(saved.writes).toBe(0)
})

it('gives up on an item Steam never answers for', async () => {
  const checks = open()
  checks.add('1', true, 7)
  vote = null
  await after(checks, 16)
  expect(saved.checks).toHaveProperty('1')
  await after(checks, 73 * 60)
  expect(saved.checks).toEqual({})
  expect(lost).toEqual([])
})
