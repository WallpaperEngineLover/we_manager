// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { expect, it, vi } from 'vitest'
import { t } from '../../i18n'
import PublishedRangePicker from './PublishedRangePicker'
import type { PublishedRange } from './workshopFilters'

it('leaves out the dates a half typed year makes', () => {
  const onChange = vi.fn<(range: PublishedRange) => void>()
  function Host() {
    const [value, setValue] = useState<PublishedRange>('any')
    return <PublishedRangePicker value={value} onChange={(range) => { onChange(range); setValue(range) }} />
  }
  render(<Host />)
  fireEvent.click(screen.getByLabelText(t('workshop.publishedPick')))
  const from = screen.getByLabelText<HTMLInputElement>(t('workshop.publishedFrom'))
  for (const value of ['0002-05-01', '0020-05-01', '0202-05-01', '2024-05-01']) {
    fireEvent.change(from, { target: { value } })
    expect(from.value).toBe(value)
  }
  expect(onChange.mock.calls).toEqual([[{ from: '2024-05-01', to: '' }]])
  fireEvent.change(from, { target: { value: '' } })
  expect(onChange).toHaveBeenLastCalledWith('any')
})
