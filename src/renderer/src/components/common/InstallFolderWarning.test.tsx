// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import InstallFolderWarning from './InstallFolderWarning'

describe('InstallFolderWarning', () => {
  it('offers the workshop folder for the install folder', () => {
    const onUse = vi.fn<() => void>()
    render(<InstallFolderWarning folder="/m/Moar Stuff/steamapps/common/wallpaper_engine" onUse={onUse} />)
    fireEvent.click(screen.getByRole('button'))
    expect(onUse).toHaveBeenCalledWith('/m/Moar Stuff/steamapps/workshop/content/431960')
  })

  it('shows nothing for the workshop folder', () => {
    const { container } = render(<InstallFolderWarning folder="/m/steamapps/workshop/content/431960" onUse={vi.fn<() => void>()} />)
    expect(container.firstChild).toBeNull()
  })
})
