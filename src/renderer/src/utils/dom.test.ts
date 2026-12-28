// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { isEditingText, isRangeKey } from './dom'

describe('isRangeKey', () => {
  it('knows the keys that move a slider', () => {
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']) {
      expect(isRangeKey(key)).toBe(true)
    }
  })

  it('ignores the keys that only move focus or modify', () => {
    for (const key of ['Tab', 'Shift', 'Control', 'Alt', 'Meta', 'Escape', 'Enter', ' ', 'a']) {
      expect(isRangeKey(key)).toBe(false)
    }
  })
})

describe('isEditingText', () => {
  it.each([['text', true], ['number', true], ['checkbox', false], ['range', false], ['color', false]])('says for a %s input: %s', (type, editing) => {
    const input = document.createElement('input')
    input.type = type
    document.body.append(input)
    input.focus()
    expect(isEditingText()).toBe(editing)
    input.remove()
    expect(isEditingText()).toBe(false)
  })
})
