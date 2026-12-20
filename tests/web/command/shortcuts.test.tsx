import { QueryClient } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../../../src/web/app.tsx'
import { overlays as commandOverlays } from '../../../src/web/features/command/index.ts'
import { overlays as editingOverlays } from '../../../src/web/features/editing/index.ts'
import { dialogBus } from '../../../src/web/lib/dialog-bus.ts'
import { onShowTask } from '../../../src/web/features/tasks/reveal.ts'
import { requestOpenChat } from '../../../src/web/lib/shell-actions.ts'
import { registry } from '../../../src/web/registry.ts'
import { buildRoutes } from '../../../src/web/router.tsx'
import { THEME_KEY } from '../../../src/web/theme/theme.ts'
import {
  expectPieceAccessible,
  fakeFetch,
  signedIn,
  stubBrowserApis,
  stubMatchMedia,
} from '../foundation/helpers.tsx'

const project = { id: 'project-1', name: 'Launch', isInbox: false, openCount: 1 }
const label = { id: 'label-1', name: 'Urgent', openCount: 1 }
const tasks = [
  {
    id: 'open-1',
    projectId: 'project-1',
    projectName: 'Launch',
    title: 'Open cross-view task',
    notes: null,
    dueDate: null,
    priority: 'medium',
    status: 'open',
    completedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    labels: [],
  },
  {
    id: 'done-1',
    projectId: 'project-1',
    projectName: 'Launch',
    title: 'Completed cross-view task',
    notes: null,
    dueDate: null,
    priority: 'medium',
    status: 'done',
    completedAt: '2026-01-01T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    labels: [],
  },
]
const requestUrls: URL[] = []

function appFetch() {
  const fetch = fakeFetch({
    'GET /api/me': signedIn(),
    'GET /api/projects': () =>
      Response.json([project, { id: 'inbox', name: 'Inbox', isInbox: true, openCount: 0 }]),
    'GET /api/labels': () => Response.json([label]),
    'GET /api/tasks': ({ url }) => {
      const query = url.searchParams.get('q')?.toLowerCase() ?? ''
      return Response.json(tasks.filter((task) => task.title.toLowerCase().includes(query)))
    },
    'GET /api/tasks/counts': () => Response.json({ inbox: 0, today: 0, upcoming: 0 }),
  })
  return Object.assign(
    (input: RequestInfo | URL, init?: RequestInit) => {
      requestUrls.push(new URL(String(input), 'http://localhost'))
      return fetch(input, init)
    },
    { calls: fetch.calls },
  )
}

function renderRealApp(fetch = appFetch(), path = '/', appRegistry = registry) {
  vi.stubGlobal('fetch', fetch)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(buildRoutes(appRegistry), { initialEntries: [path] })
  return {
    ...render(<App registry={appRegistry} router={router} queryClient={client} />),
    router,
    fetch,
  }
}

beforeEach(() => {
  requestUrls.length = 0
  stubMatchMedia({ width: 1280 })
  stubBrowserApis()
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.closest('[inert]')
      ? ([] as unknown as DOMRectList)
      : ([{} as DOMRect] as unknown as DOMRectList)
  })
  localStorage.clear()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  dialogBus.close()
})

describe('real command feature', () => {
  it('is a named lazy overlay in the real registry and mounts with EditingDialogs', async () => {
    expect(commandOverlays).toBeDefined()
    expect(typeof commandOverlays).not.toBe('function')
    expect(registry.overlays).toContain(editingOverlays)
    expect(registry.overlays).toContain(commandOverlays)
    const { fetch } = renderRealApp()
    await screen
      .findByRole('heading', { name: 'Your Inbox is empty' })
      .catch(() => screen.findByRole('heading', { name: /Inbox/ }))
    await userEvent.keyboard('{Control>}k{/Control}')
    expect(await screen.findByRole('dialog', { name: 'Command palette' })).toBeInTheDocument()
    expect(fetch.calls.some((call) => call.path === '/api/projects')).toBe(true)
  })

  it('filters commands, navigates projects and labels, and opens Settings', async () => {
    const user = userEvent.setup()
    const { router } = renderRealApp()
    await screen.findByRole('complementary', { name: 'Sidebar' })
    await user.keyboard('{Control>}k{/Control}')
    const input = await screen.findByRole('combobox', { name: 'Search commands and tasks' })
    await expectPieceAccessible(screen.getByRole('dialog', { name: 'Command palette' }))
    await user.type(input, 'Launch')
    expect(await screen.findByRole('option', { name: /Launch Project/ })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Inbox View' })).toBeNull()
    await user.click(screen.getByRole('option', { name: /Launch Project/ }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/projects/project-1'))

    await user.keyboard('{Control>}k{/Control}')
    const again = await screen.findByRole('combobox', { name: 'Search commands and tasks' })
    await user.clear(again)
    await user.type(again, 'Urgent')
    await user.click(await screen.findByRole('option', { name: /Urgent Label/ }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/labels/label-1'))
    await user.keyboard('{Control>}k{/Control}')
    await user.click(await screen.findByRole('option', { name: /Settings/ }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/settings'))
  })

  it('names palette options from their visible text', async () => {
    const user = userEvent.setup()
    renderRealApp()
    await screen.findByRole('complementary', { name: 'Sidebar' })
    await user.keyboard('{Control>}k{/Control}')
    const option = await screen.findByRole('option', { name: 'New task Action' })
    expect(option).toHaveAccessibleName('New task Action')
    expect(option).toHaveTextContent('New task Action')
    await expectPieceAccessible(screen.getByRole('dialog', { name: 'Command palette' }))
  })

  it('queries open and completed tasks globally with status all and reveals a selected task', async () => {
    const user = userEvent.setup()
    const fetch = appFetch()
    renderRealApp(fetch)
    await screen.findByRole('complementary', { name: 'Sidebar' })
    await user.keyboard('{Control>}k{/Control}')
    const input = await screen.findByRole('combobox', { name: 'Search commands and tasks' })
    await user.type(input, 'cross-view')
    await expectPieceAccessible(screen.getByRole('dialog', { name: 'Command palette' }))
    const option = await screen.findByRole('option', { name: /Open cross-view task/ })
    expect(
      await screen.findByRole('option', { name: /Completed cross-view task/ }),
    ).toBeInTheDocument()
    await waitFor(() =>
      expect(
        requestUrls.some(
          (url) =>
            url.pathname === '/api/tasks' &&
            url.searchParams.get('q') === 'cross-view' &&
            url.searchParams.get('status') === 'all' &&
            !url.searchParams.has('view'),
        ),
      ).toBe(true),
    )
    const shown = vi.fn()
    const unsubscribe = onShowTask(shown)
    await user.click(option)
    await waitFor(() => expect(shown).toHaveBeenCalledWith('open-1'))
    unsubscribe()
  })

  it('persists theme toggle and opens help with focus and Escape', async () => {
    const user = userEvent.setup()
    renderRealApp()
    await screen.findByRole('complementary', { name: 'Sidebar' })
    await user.keyboard('{Control>}k{/Control}')
    await user.click(await screen.findByRole('option', { name: /Toggle theme/ }))
    expect(localStorage.getItem(THEME_KEY)).toBe('dark')
    await user.keyboard('?')
    const help = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })
    expect(document.getElementById('shortcut-close')).toHaveFocus()
    await user.keyboard('{Tab}')
    expect(help.querySelector('button[aria-label="Close"]')).toHaveFocus()
    await user.keyboard('{Shift>}{Tab}{/Shift}')
    expect(document.getElementById('shortcut-close')).toHaveFocus()
    await expectPieceAccessible(help)
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('announces an empty palette result accessibly', async () => {
    const user = userEvent.setup()
    renderRealApp()
    await screen.findByRole('searchbox', { name: 'Search tasks' })
    await user.keyboard('{Control>}k{/Control}')
    const input = await screen.findByRole('combobox', { name: 'Search commands and tasks' })
    await user.type(input, 'no matching command here')
    await expectPieceAccessible(screen.getByRole('dialog', { name: 'Command palette' }))
  })

  it('opens and closes the palette with Escape and returns focus to the opener', async () => {
    const user = userEvent.setup()
    renderRealApp()
    const opener = await screen.findByRole('button', { name: 'su@example.com' })
    opener.focus()
    await user.keyboard('{Control>}k{/Control}')
    expect(await screen.findByRole('dialog', { name: 'Command palette' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(opener).toHaveFocus())
  })

  it('opens chat from the palette and focuses the chat box on desktop', async () => {
    const user = userEvent.setup()
    renderRealApp()
    await screen.findByRole('searchbox', { name: 'Search tasks' })
    await user.keyboard('{Control>}k{/Control}')
    await user.click(await screen.findByRole('option', { name: /Open chat/ }))
    await waitFor(() => expect(screen.getByRole('complementary', { name: 'Chat' })).toHaveFocus())
    expect(screen.getByRole('complementary', { name: 'Chat' })).toContainElement(
      screen.getByLabelText('Message'),
    )
  })

  it('offers Settings only when the registry has its route', async () => {
    const user = userEvent.setup()
    const settingsRegistry = {
      ...registry,
      routes: [...registry.routes, { path: '/settings', element: <h1>Settings</h1> }],
    }
    renderRealApp(appFetch(), '/', settingsRegistry)
    await screen.findByRole('searchbox', { name: 'Search tasks' })
    await user.keyboard('{Control>}k{/Control}')
    expect(await screen.findByRole('option', { name: /Settings View/ })).toBeInTheDocument()
  })

  it('searches tasks from outside a list and describes empty results', async () => {
    const user = userEvent.setup()
    renderRealApp(appFetch(), '/not-a-task-view')
    await screen.findByRole('heading', { name: 'Page not found' })
    await user.keyboard('/')
    const input = await screen.findByRole('combobox', { name: 'Search tasks' })
    expect(input).toHaveFocus()
    expect(screen.getByText('Type to search tasks.')).toBeVisible()
    expect(screen.queryAllByRole('option')).toHaveLength(0)

    await user.type(input, 'cross-view')
    const open = await screen.findByRole('option', { name: /Open cross-view task/ })
    const completed = screen.getByRole('option', { name: /Completed cross-view task/ })
    expect(screen.getAllByRole('option')).toEqual([open, completed])
    expect(open.id).not.toBe('')
    expect(input).toHaveAttribute('aria-activedescendant', open.id)
    await user.keyboard('{ArrowDown}')
    expect(completed.id).not.toBe('')
    expect(input).toHaveAttribute('aria-activedescendant', completed.id)

    await user.clear(input)
    await user.type(input, 'unmatched')
    await waitFor(() =>
      expect(requestUrls.some((url) => url.searchParams.get('q') === 'unmatched')).toBe(true),
    )
    expect(screen.getByText('No matching tasks.')).toBeVisible()
    expect(input).toHaveAttribute('aria-expanded', 'false')
    expect(input).not.toHaveAttribute('aria-activedescendant')
  })

  it('ignores Ctrl+Shift+K and opens the palette with Ctrl+K', async () => {
    const user = userEvent.setup()
    renderRealApp()
    const opener = await screen.findByRole('button', { name: 'su@example.com' })
    opener.focus()
    await user.keyboard('{Control>}{Shift>}K{/Shift}{/Control}')
    expect(dialogBus.get()).toBeNull()
    await user.keyboard('{Control>}k{/Control}')
    expect(await screen.findByRole('dialog', { name: 'Command palette' })).toBeVisible()
  })

  it('focuses list search when available and skips inert list search', async () => {
    const user = userEvent.setup()
    const { router } = renderRealApp()
    await screen.findByRole('searchbox', { name: 'Search tasks' })
    await user.keyboard('/')
    expect(screen.getByRole('searchbox', { name: 'Search tasks' })).toHaveFocus()
    await act(() => router.navigate('/not-a-task-view'))
    await screen.findByRole('heading', { name: 'Page not found' })
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    await user.keyboard('/')
    expect(await screen.findByRole('dialog', { name: 'Search tasks' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await act(() => router.navigate('/inbox'))
    const search = await screen.findByRole('searchbox', { name: 'Search tasks' })
    search.closest('main')?.setAttribute('inert', '')
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    await user.keyboard('/')
    expect(await screen.findByRole('dialog', { name: 'Search tasks' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    search.closest('main')?.removeAttribute('inert')
  })

  it('supports g navigation, ignores shifted shortcuts, and handles task palette arrows', async () => {
    const user = userEvent.setup()
    const { router } = renderRealApp()
    await screen.findByRole('complementary', { name: 'Sidebar' })
    await user.keyboard('g')
    await user.keyboard('t')
    await waitFor(() => expect(router.state.location.pathname).toBe('/today'))
    await user.keyboard('{Shift>}n{/Shift}')
    expect(dialogBus.get()).toBeNull()
    await user.keyboard('{Control>}k{/Control}')
    await screen.findByRole('combobox', { name: 'Search commands and tasks' })
    await user.keyboard('{ArrowDown}{Enter}')
    await waitFor(() => expect(dialogBus.get()).toBeNull())
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Command palette' })).toBeNull(),
    )
  })

  it('suppresses shortcuts while editing or when either dialog system is open', async () => {
    renderRealApp()
    await screen.findByRole('searchbox', { name: 'Search tasks' })
    const targets: HTMLElement[] = [
      document.createElement('input'),
      document.createElement('textarea'),
      document.createElement('select'),
      document.createElement('div'),
    ]
    Object.defineProperty(targets[3], 'isContentEditable', { value: true })
    for (const target of targets) {
      dialogBus.close()
      document.body.append(target)
      target.focus()
      target.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'n', bubbles: true, cancelable: true }),
      )
      expect(dialogBus.get()).toBeNull()
      target.remove()
    }
    const composing = new KeyboardEvent('keydown', { key: 'n', bubbles: true, cancelable: true })
    Object.defineProperty(composing, 'isComposing', { value: true })
    window.dispatchEvent(composing)
    expect(dialogBus.get()).toBeNull()
    const prevented = new KeyboardEvent('keydown', { key: 'n', bubbles: true, cancelable: true })
    prevented.preventDefault()
    window.dispatchEvent(prevented)
    expect(dialogBus.get()).toBeNull()
    dialogBus.open({ kind: 'confirm', title: 'Dialog', confirmLabel: 'OK', onConfirm: () => {} })
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'n', bubbles: true, cancelable: true }),
    )
    expect(dialogBus.get()?.kind).toBe('confirm')
    dialogBus.close()
    const modal = document.createElement('div')
    modal.setAttribute('role', 'dialog')
    modal.setAttribute('aria-modal', 'true')
    document.body.append(modal)
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'n', bubbles: true, cancelable: true }),
    )
    expect(dialogBus.get()).toBeNull()
    modal.remove()
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'n', bubbles: true, cancelable: true }),
    )
    expect(dialogBus.get()?.kind).toBe('task')
  })
})

describe('shell chat opener', () => {
  it('closes the phone sidebar before opening chat', async () => {
    stubMatchMedia({ width: 360 })
    const user = userEvent.setup()
    renderRealApp()
    await screen.findByRole('searchbox', { name: 'Search tasks' })
    const menuButton = await screen.findByRole('button', { name: 'Menu' })
    await user.click(menuButton)
    await waitFor(() =>
      expect(screen.getByRole('complementary', { name: 'Sidebar' })).toHaveAttribute(
        'data-open',
        'true',
      ),
    )
    act(() => requestOpenChat())
    await waitFor(() => {
      expect(screen.getByRole('complementary', { name: 'Sidebar' })).toHaveAttribute(
        'data-open',
        'false',
      )
      expect(screen.getByRole('complementary', { name: 'Chat' })).toHaveAttribute(
        'data-open',
        'true',
      )
    })
  })

  it('opens and focuses chat on tablet', async () => {
    stubMatchMedia({ width: 800 })
    renderRealApp()
    await screen.findByRole('complementary', { name: 'Chat' })
    act(() => requestOpenChat())
    await waitFor(() => expect(screen.getByRole('complementary', { name: 'Chat' })).toHaveFocus())
    expect(screen.getByRole('complementary', { name: 'Chat' })).toHaveAttribute('data-open', 'true')
  })

  it('focuses the visible desktop chat pane', async () => {
    stubMatchMedia({ width: 1280 })
    renderRealApp()
    await screen.findByRole('complementary', { name: 'Chat' })
    act(() => requestOpenChat())
    await waitFor(() => expect(screen.getByRole('complementary', { name: 'Chat' })).toHaveFocus())
  })
})
