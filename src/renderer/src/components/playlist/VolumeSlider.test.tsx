// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import VolumeSlider from './VolumeSlider'

it('follows the drag, saves once when let go and keeps the value until it is saved', async () => {
  let saved!: () => void
  const onSave = vi.fn<(volume: number) => Promise<void>>(() => new Promise((resolve) => { saved = resolve }))
  render(<VolumeSlider value={20} onSave={onSave} />)
  const slider = screen.getByRole('slider')
  fireEvent.pointerDown(slider)
  fireEvent.change(slider, { target: { value: '50' } })
  fireEvent.change(slider, { target: { value: '70' } })
  expect(screen.getByText('70')).toBeTruthy()
  expect(onSave).not.toHaveBeenCalled()
  fireEvent.pointerUp(slider)
  fireEvent.blur(slider)
  expect(onSave.mock.calls).toEqual([[70]])
  expect(screen.getByText('70')).toBeTruthy()
  await act(async () => { saved() })
  expect(screen.getByText('20')).toBeTruthy()
})
