// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore } from '../store'
import { handleSidebarTrashChord, sidebarHoldsFocus } from '../lib/sidebar-note-actions'
import { openNoteFromTreeClick } from './Sidebar'

// Clicking a note in the tree handed the keyboard to the editor, so Delete
// and the arrows reached nobody until Tab put focus back on the tree.
describe('a click on a note in the sidebar tree', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      return window.setTimeout(() => callback(performance.now()), 0)
    })
    document.body.innerHTML = `
      <aside data-zen-sidebar tabindex="-1">
        <div role="button" tabindex="0" data-sidebar-idx="0" data-sidebar-type="note"
          data-sidebar-path="inbox/Plans.md">Plans</div>
      </aside>
      <div data-pane-id="main"><textarea></textarea></div>
    `
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('opens the note and moves focus onto the tree, so Delete reaches the sidebar', async () => {
    useStore.setState({ sidebarOpen: true, focusedPanel: 'editor', sidebarCursorIndex: 0 })
    const editor = document.querySelector('textarea')!
    // Opening the note lets the editor pane take focus and claim the panel.
    const open = vi.fn(async (_path: string) => {
      editor.focus()
      useStore.getState().setFocusedPanel('editor')
    })

    await openNoteFromTreeClick('inbox/Plans.md', open)
    await vi.runAllTimersAsync()

    expect(open).toHaveBeenCalledWith('inbox/Plans.md')
    const sidebar = document.querySelector<HTMLElement>('[data-zen-sidebar]')!
    expect(sidebar.contains(document.activeElement)).toBe(true)
    expect(useStore.getState().focusedPanel).toBe('sidebar')
    expect(sidebarHoldsFocus(useStore.getState())).toBe(true)

    const trash = vi.fn()
    const onKey = (event: KeyboardEvent): void => {
      handleSidebarTrashChord(event, () => useStore.getState(), trash)
    }
    window.addEventListener('keydown', onKey, true)
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true })
    )
    window.removeEventListener('keydown', onKey, true)
    expect(trash).toHaveBeenCalledTimes(1)
  })
})
