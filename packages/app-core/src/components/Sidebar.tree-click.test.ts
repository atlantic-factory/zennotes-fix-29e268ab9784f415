import { describe, expect, it, vi } from 'vitest'
import { useStore } from '../store'
import { sidebarHoldsFocus } from '../lib/sidebar-note-actions'
import { openNoteFromTreeClick } from './Sidebar'

// Clicking a note in the tree handed the keyboard to the editor, so Delete
// and the arrows reached nobody until Tab put focus back on the tree.
describe('a click on a note in the sidebar tree', () => {
  it('opens the note and leaves the keyboard on the tree for Delete and the arrows', async () => {
    useStore.setState({ sidebarOpen: true, focusedPanel: 'editor' })
    const open = vi.fn((_path: string) => Promise.resolve())

    await openNoteFromTreeClick('inbox/Plans.md', open)

    expect(open).toHaveBeenCalledWith('inbox/Plans.md')
    expect(useStore.getState().focusedPanel).toBe('sidebar')
    expect(sidebarHoldsFocus(useStore.getState())).toBe(true)
  })
})
