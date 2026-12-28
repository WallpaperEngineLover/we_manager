// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { BUILT_IN_PRESETS } from '@shared/engineFlags'
import { setLanguage } from '../i18n'
import { presetName } from './engineFlags'

afterEach(() => { setLanguage('en') })

it('translates the name of every built-in preset', () => {
  setLanguage('ja')
  for (const preset of BUILT_IN_PRESETS.filter(({ name }) => name !== 'Steam Deck')) expect(presetName(preset)).not.toBe(preset.name)
  expect(presetName({ id: 'x', name: 'Mine', flags: {} })).toBe('Mine')
})
