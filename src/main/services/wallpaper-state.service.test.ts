import { beforeEach, describe, expect, it, vi } from 'vitest'

const writes: string[] = []

vi.mock('electron', () => ({ app: { on: () => {} } }))
vi.mock('electron-store', () => ({
  default: class {
    private data: Record<string, unknown> = {}
    get(key: string): unknown {
      return this.data[key]
    }
    set(key: string, value: unknown): void {
      writes.push(key)
      this.data[key] = value
    }
  }
}))

import {
  clearAssignment,
  getAssignments,
  getSpanGroups,
  isSplitActive,
  markSplitActive,
  setAssignment,
  setSpanAssignment,
  spanGroupOf
} from './wallpaper-state.service'

beforeEach(() => {
  clearAssignment()
  writes.length = 0
})

describe('split flag', () => {
  it('is dropped when a single wallpaper takes the screen, and only there', () => {
    setAssignment('DP-1', 'a')
    setAssignment('DP-2', 'b')
    markSplitActive('DP-1')
    markSplitActive('DP-2')

    setAssignment('DP-1', 'c')

    expect(isSplitActive('DP-1')).toBe(false)
    expect(isSplitActive('DP-2')).toBe(true)
  })

  it('is dropped everywhere when the shared screen takes a wallpaper', () => {
    setAssignment('DP-1', 'a')
    markSplitActive('DP-1')

    setAssignment('*', 'b')

    expect(isSplitActive('DP-1')).toBe(false)
    expect(getAssignments()).toEqual({ '*': 'b' })
  })

  it('goes with the assignment of one screen, or all of them', () => {
    setAssignment('DP-1', 'a')
    setAssignment('DP-2', 'b')
    markSplitActive('DP-1')
    markSplitActive('DP-2')

    clearAssignment('DP-1')
    expect(isSplitActive('DP-1')).toBe(false)
    expect(isSplitActive('DP-2')).toBe(true)

    clearAssignment()
    expect(isSplitActive('DP-2')).toBe(false)
  })

  it('stays when only the shared assignment is cleared', () => {
    setAssignment('DP-1', 'a')
    markSplitActive('DP-1')

    clearAssignment('*')

    expect(isSplitActive('DP-1')).toBe(true)
  })

  it('costs no extra write while no split was ever active', () => {
    setAssignment('DP-1', 'a')
    clearAssignment('DP-1')
    clearAssignment()

    expect(writes).not.toContain('splitActive')
  })
})

describe('span groups', () => {
  beforeEach(() => {
    clearAssignment()
  })

  it('give every screen of the group the wallpaper and remember the group', () => {
    setSpanAssignment(['DP-1', 'DP-2'], 'w1')
    expect(getAssignments()).toEqual({ 'DP-1': 'w1', 'DP-2': 'w1' })
    expect(getSpanGroups()).toEqual({ 'DP-1': ['DP-1', 'DP-2'] })
    expect(spanGroupOf('DP-2')).toEqual(['DP-1', 'DP-2'])
    expect(spanGroupOf('DP-3')).toBeNull()
  })

  it('end for all its screens when one of them takes a single wallpaper', () => {
    setSpanAssignment(['DP-1', 'DP-2'], 'w1')
    setAssignment('DP-2', 'w2')
    expect(getAssignments()).toEqual({ 'DP-2': 'w2' })
    expect(getSpanGroups()).toEqual({})
  })

  it('end for all its screens when one of them is cleared', () => {
    setSpanAssignment(['DP-1', 'DP-2'], 'w1')
    setAssignment('DP-3', 'w3')
    clearAssignment('DP-1')
    expect(getAssignments()).toEqual({ 'DP-3': 'w3' })
    expect(getSpanGroups()).toEqual({})
  })

  it('leave the screens next to them alone', () => {
    setAssignment('DP-3', 'w3')
    setSpanAssignment(['DP-1', 'DP-2'], 'w1')
    expect(getAssignments()).toEqual({ 'DP-1': 'w1', 'DP-2': 'w1', 'DP-3': 'w3' })
  })

  it('are replaced by a new group that shares a screen', () => {
    setSpanAssignment(['DP-1', 'DP-2'], 'w1')
    setSpanAssignment(['DP-2', 'DP-3'], 'w2')
    expect(getAssignments()).toEqual({ 'DP-2': 'w2', 'DP-3': 'w2' })
    expect(getSpanGroups()).toEqual({ 'DP-2': ['DP-2', 'DP-3'] })
  })

  it('are all dropped when the shared screen takes a wallpaper', () => {
    setSpanAssignment(['DP-1', 'DP-2'], 'w1')
    setAssignment('*', 'w2')
    expect(getAssignments()).toEqual({ '*': 'w2' })
    expect(getSpanGroups()).toEqual({})
  })
})
