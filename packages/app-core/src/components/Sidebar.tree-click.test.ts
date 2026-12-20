// @vitest-environment jsdom
import { act, createElement, Fragment } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NoteMeta } from '@shared/ipc'
import { useStore } from '../store'
import {
  handleSidebarTrashChord,
  installSidebarTrashKeys,
  sidebarHoldsFocus
} from '../lib/sidebar-note-actions'
import { runNoteBatchAction, runNoteLifecycleAction } from '../lib/note-lifecycle-actions'
import { openNoteFromTreeClick, Sidebar } from './Sidebar'
import { VimNav } from './VimNav'

// The confirm and the move are the lifecycle actions' business; what matters
// here is which notes the keys hand them.
vi.mock('../lib/note-lifecycle-actions', () => ({
  runNoteLifecycleAction: vi.fn().mockResolvedValue('completed'),
  runNoteBatchAction: vi.fn().mockResolvedValue(true),
  runEmptyTrash: vi.fn()
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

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

function note(title: string): NoteMeta {
  return {
    path: `inbox/${title}.md`,
    title,
    folder: 'inbox',
    siblingOrder: 0,
    createdAt: 0,
    updatedAt: 0,
    size: 0,
    tags: [],
    wikilinks: [],
    hasAttachments: false,
    assetEmbeds: [],
    excerpt: ''
  }
}

const sidebarRows = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>('[data-sidebar-idx]')
]

const noteRow = (title: string): HTMLElement =>
  document.querySelector<HTMLElement>(`[data-sidebar-path="inbox/${title}.md"]`)!

const sidebar = (): HTMLElement => document.querySelector<HTMLElement>('[data-zen-sidebar]')!

/** A mouse click on a row, with no focus change of its own: jsdom, like
 *  WebKit on a button, leaves focus where it was. */
async function clickRow(title: string, init: MouseEventInit = {}): Promise<void> {
  const row = noteRow(title)
  await act(async () => {
    for (const type of ['mousedown', 'mouseup', 'click']) {
      row.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...init }))
    }
  })
}

/** A key pressed wherever focus is, as the keyboard sends it. */
async function press(key: string): Promise<KeyboardEvent> {
  const event = new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true })
  await act(async () => {
    ;(document.activeElement ?? document.body).dispatchEvent(event)
  })
  return event
}

// The issue's flows end to end: the real tree, its rows clicked with the
// mouse, then keys pressed where focus landed, while the editor tries to keep
// the keyboard the way an opening note does.
describe('the sidebar keys after a click in the tree', () => {
  let host: HTMLDivElement
  let root: Root
  let originalState: ReturnType<typeof useStore.getState>
  let editor: HTMLTextAreaElement
  let uninstallTrashKeys: () => void

  beforeEach(async () => {
    originalState = useStore.getState()
    vi.mocked(runNoteLifecycleAction).mockClear()
    vi.mocked(runNoteBatchAction).mockClear()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {}
      })
    })
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn()
    })
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} })
    // jsdom has no layout: every row gets a box, one under the other in the
    // order the tree draws them, which is what the arrows walk.
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(
      () => [{ width: 200, height: 24 }] as unknown as DOMRectList
    )
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      const top = Math.max(0, sidebarRows().indexOf(this)) * 24
      return { top, bottom: top + 24, left: 0, right: 200, width: 200, height: 24 } as DOMRect
    })
    const known: Record<string, unknown> = {
      platformSync: () => 'win32',
      getAppInfo: () => ({ runtime: 'desktop' }),
      getCapabilities: () => ({})
    }
    ;(window as unknown as { zen: unknown }).zen = new Proxy(known, {
      get: (target, name: string) =>
        target[name] ?? (name.startsWith('on') ? () => () => {} : async () => null)
    })
    editor = document.createElement('textarea')
    document.body.append(editor)
    editor.focus()
    useStore.setState({
      vault: { root: '/v', name: 'v' },
      notes: [note('One'), note('Two'), note('Three')],
      collapsedFolders: [],
      sidebarOpen: true,
      selectedPath: null,
      focusedPanel: 'editor',
      tabsEnabled: false,
      sidebarCursorIndex: 0,
      refreshNotes: vi.fn(async () => {}),
      // Opening a note lets the editor take focus and claim the panel.
      selectNote: vi.fn(async (path: string) => {
        editor.focus()
        useStore.setState({ selectedPath: path, focusedPanel: 'editor' } as never)
      })
    } as never)
    uninstallTrashKeys = installSidebarTrashKeys(() => useStore.getState())
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
  })

  afterEach(() => {
    act(() => root.unmount())
    uninstallTrashKeys()
    document.body.innerHTML = ''
    useStore.setState(originalState, true)
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  async function mount(vimMode: boolean): Promise<void> {
    useStore.setState({ vimMode } as never)
    await act(async () =>
      root.render(createElement(Fragment, null, createElement(Sidebar), createElement(VimNav)))
    )
  }

  const cursorPath = (): string | undefined =>
    document.querySelector<HTMLElement>(
      `[data-sidebar-idx="${useStore.getState().sidebarCursorIndex}"]`
    )?.dataset.sidebarPath

  it.each([
    ['off', false],
    ['on', true]
  ])(
    'moves the cursor with the arrows and trashes the row it lands on, Vim mode %s',
    async (_mode, vimMode) => {
      await mount(vimMode)
      await clickRow('One')
      expect(useStore.getState().selectNote).toHaveBeenCalledWith('inbox/One.md')
      await vi.waitFor(() => expect(sidebar().contains(document.activeElement)).toBe(true))
      expect(cursorPath()).toBe('inbox/One.md')

      const down = await press('ArrowDown')
      // Taken by the tree, not left to scroll it.
      expect(down.defaultPrevented).toBe(true)
      expect(cursorPath()).toBe('inbox/Two.md')
      await press('ArrowDown')
      await press('ArrowUp')
      expect(cursorPath()).toBe('inbox/Two.md')

      await press('Delete')
      await vi.waitFor(() =>
        expect(runNoteLifecycleAction).toHaveBeenCalledWith('inbox/Two.md', 'trash')
      )
      expect(runNoteLifecycleAction).toHaveBeenCalledTimes(1)
      expect(runNoteBatchAction).not.toHaveBeenCalled()
    }
  )

  it('trashes a Ctrl-click selection with one Delete, focus starting in the editor', async () => {
    await mount(false)
    await clickRow('One', { ctrlKey: true })
    await clickRow('Three', { ctrlKey: true })
    // A selection gesture opens nothing.
    expect(useStore.getState().selectNote).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(sidebar().contains(document.activeElement)).toBe(true))
    expect(useStore.getState().focusedPanel).toBe('sidebar')

    await press('Delete')
    await vi.waitFor(() =>
      expect(runNoteBatchAction).toHaveBeenCalledWith(['inbox/One.md', 'inbox/Three.md'], 'trash')
    )
    expect(runNoteBatchAction).toHaveBeenCalledTimes(1)
    expect(runNoteLifecycleAction).not.toHaveBeenCalled()
  })

  it('trashes a Shift-click range with one Delete', async () => {
    await mount(false)
    await clickRow('One')
    await vi.waitFor(() => expect(sidebar().contains(document.activeElement)).toBe(true))
    await clickRow('Three', { shiftKey: true })
    await vi.waitFor(() => expect(sidebar().contains(document.activeElement)).toBe(true))

    await press('Delete')
    await vi.waitFor(() =>
      expect(runNoteBatchAction).toHaveBeenCalledWith(
        ['inbox/One.md', 'inbox/Two.md', 'inbox/Three.md'],
        'trash'
      )
    )
    expect(runNoteBatchAction).toHaveBeenCalledTimes(1)
    expect(runNoteLifecycleAction).not.toHaveBeenCalled()
  })
})
