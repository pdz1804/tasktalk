import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  parseTaskDropTarget,
  taskDropTargetId,
} from '../../../src/web/components/shell/app-shell.tsx'
import { THEME_KEY } from '../../../src/web/theme/theme.ts'
import { dialogBus, useDialogRequestOf } from '../../../src/web/lib/dialog-bus.ts'
import { requestOpenChat } from '../../../src/web/lib/shell-actions.ts'
import type { Feature } from '../../../src/web/registry.ts'
import { expectNoViolations } from '../../helpers/axe.ts'
import {
  expectPieceAccessible,
  fakeFetch,
  renderApp,
  signedIn,
  stubBrowserApis,
  stubMatchMedia,
} from './helpers.tsx'

const Nav = () => (
  <a href="/inbox" className="block">
    Inbox
  </a>
)
const Chat = () => (
  <div>
    <h2>Assistant</h2>
    <input aria-label="Message" />
  </div>
)
function ConfirmOverlay() {
  const request = useDialogRequestOf('confirm')
  return request ? <p role="status">asked: {request.title}</p> : null
}

// A feature made only for these tests: it stands where a real one will plug in.
const fakeFeature: Feature = {
  routes: [
    { path: '/', element: <h1>Tasks page</h1> },
    { path: '/sign-in', element: <h1>Sign in page</h1>, public: true },
  ],
  sidebar: Nav,
  overlays: [ConfirmOverlay],
  chatPanel: Chat,
}
const features = { './features/fake/index.ts': fakeFeature }

beforeEach(() => {
  stubMatchMedia()
  stubBrowserApis()
  localStorage.clear()
})
afterEach(() => {
  vi.unstubAllGlobals()
  dialogBus.close()
})

describe('drop target ids', () => {
  it('keeps sidebar and list ids distinct while parsing both to the same move', () => {
    const targets = [{ kind: 'today' as const }, { kind: 'project' as const, projectId: 'p1' }]
    for (const target of targets) {
      const sidebarId = taskDropTargetId(target)
      const listId = taskDropTargetId(target, 'list')
      expect(listId).not.toBe(sidebarId)
      expect(parseTaskDropTarget(sidebarId)).toEqual(target)
      expect(parseTaskDropTarget(listId)).toEqual(target)
    }
    expect(parseTaskDropTarget('list:drop:project:')).toBeNull()
    expect(parseTaskDropTarget('drop:elsewhere')).toBeNull()
  })
})

describe('shell with no feature installed', () => {
  it('shows an empty state inside the landmarks, with the chat slot said to be empty', async () => {
    const { container } = renderApp({ fetch: fakeFetch({ 'GET /api/me': signedIn() }) })
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Nothing here yet' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: 'Sidebar' })).toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: 'Chat' })).toHaveTextContent(/not installed/)
    expect(screen.getByRole('navigation', { name: 'Panels' })).toBeInTheDocument()
    await expectNoViolations(container)
  })
})

describe('shell with a feature installed', () => {
  const me = () => fakeFetch({ 'GET /api/me': signedIn() })

  it('puts the feature route in the centre and its slots around it', async () => {
    renderApp({ features, fetch: me() })
    expect(await screen.findByRole('heading', { name: 'Tasks page' })).toBeInTheDocument()
    expect(
      within(screen.getByRole('navigation', { name: 'Views' })).getByText('Inbox'),
    ).toBeInTheDocument()
    expect(
      within(screen.getByRole('complementary', { name: 'Chat' })).getByText('Assistant'),
    ).toBeInTheDocument()
  })

  it('mounts the overlays once, where they hear the dialog bus', async () => {
    renderApp({ features, fetch: me() })
    await screen.findByRole('heading', { name: 'Tasks page' })
    act(() =>
      dialogBus.open({
        kind: 'confirm',
        title: 'Delete it?',
        confirmLabel: 'Delete',
        onConfirm: () => {},
      }),
    )
    expect(screen.getByText('asked: Delete it?')).toBeInTheDocument()
  })

  it('shows a public route on its own, without the shell and without asking who is signed in', async () => {
    const fetch = me()
    renderApp({ features, fetch, path: '/sign-in' })
    expect(await screen.findByRole('heading', { name: 'Sign in page' })).toBeInTheDocument()
    expect(screen.queryByRole('complementary', { name: 'Sidebar' })).toBeNull()
    expect(fetch.calls).toHaveLength(0)
  })

  it('says a page is not found when features exist but none matches', async () => {
    renderApp({ features, fetch: me(), path: '/nowhere' })
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go to the start' })).toHaveAttribute('href', '/')
  })

  it('has no accessibility violations', async () => {
    const { container } = renderApp({ features, fetch: me() })
    await screen.findByRole('heading', { name: 'Tasks page' })
    await expectNoViolations(container)
  })

  it('opens the chat when another part of the shell asks for it', async () => {
    stubMatchMedia({ width: 800 })
    renderApp({ features, fetch: me() })
    await screen.findByRole('heading', { name: 'Tasks page' })
    const chat = screen.getByRole('complementary', { name: 'Chat' })
    expect(chat).toHaveAttribute('data-open', 'false')

    act(() => requestOpenChat())

    expect(chat).toHaveAttribute('data-open', 'true')
    await waitFor(() => expect(chat).toHaveFocus())
  })
})

describe('panels that slide over (below 1024 px)', () => {
  const me = () => fakeFetch({ 'GET /api/me': signedIn() })

  it('opens the sidebar from the menu button, closes on Escape and gives focus back', async () => {
    const user = userEvent.setup()
    renderApp({ features, fetch: me() })
    await screen.findByRole('heading', { name: 'Tasks page' })
    const menu = screen.getByRole('button', { name: 'Menu' })
    const sidebar = screen.getByRole('complementary', { name: 'Sidebar' })
    expect(menu).toHaveAttribute('aria-expanded', 'false')
    expect(sidebar).toHaveAttribute('data-open', 'false')

    await user.click(menu)
    expect(menu).toHaveAttribute('aria-expanded', 'true')
    expect(sidebar).toHaveAttribute('data-open', 'true')
    expect(sidebar).toHaveFocus()

    await user.keyboard('{Escape}')
    expect(sidebar).toHaveAttribute('data-open', 'false')
    expect(menu).toHaveFocus()
  })

  it('opens the chat from the header on a tablet and closes it from the dimmed page', async () => {
    const user = userEvent.setup()
    renderApp({ features, fetch: me() })
    await screen.findByRole('heading', { name: 'Tasks page' })
    const chat = screen.getByRole('complementary', { name: 'Chat' })
    const toggle = screen.getByRole('button', { name: 'Chat', expanded: false })

    await user.click(toggle)
    expect(chat).toHaveAttribute('data-open', 'true')
    expect(chat).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Close panel', hidden: true }))
    expect(chat).toHaveAttribute('data-open', 'false')

    await user.click(toggle)
    await user.click(within(chat).getByRole('button', { name: 'Close chat' }))
    expect(chat).toHaveAttribute('data-open', 'false')
  })

  it('switches between Tasks and Chat with the bottom bar on a phone', async () => {
    const user = userEvent.setup()
    renderApp({ features, fetch: me() })
    await screen.findByRole('heading', { name: 'Tasks page' })
    const bar = within(screen.getByRole('navigation', { name: 'Panels' }))
    const chat = screen.getByRole('complementary', { name: 'Chat' })
    expect(bar.getByRole('button', { name: 'Tasks' })).toHaveAttribute('aria-current', 'page')

    await user.click(bar.getByRole('button', { name: 'Chat' }))
    expect(chat).toHaveAttribute('data-open', 'true')
    expect(bar.getByRole('button', { name: 'Chat' })).toHaveAttribute('aria-current', 'page')
    expect(bar.getByRole('button', { name: 'Tasks' })).not.toHaveAttribute('aria-current')

    await user.click(bar.getByRole('button', { name: 'Tasks' }))
    expect(chat).toHaveAttribute('data-open', 'false')
  })

  it('keeps the chat mounted while it is closed, so a conversation survives', async () => {
    const user = userEvent.setup()
    renderApp({ features, fetch: me() })
    await screen.findByRole('heading', { name: 'Tasks page' })
    const field = screen.getByLabelText('Message', { selector: 'input' })
    await user.type(field, 'hello')
    await user.click(screen.getByRole('button', { name: 'Chat', expanded: false }))
    await user.keyboard('{Escape}')
    expect(screen.getByLabelText('Message', { selector: 'input' })).toBe(field)
    expect(field).toHaveValue('hello')
  })
})

describe('what is behind an open panel', () => {
  const me = () => fakeFetch({ 'GET /api/me': signedIn() })
  const isInert = (element: HTMLElement) => element.hasAttribute('inert')
  const parts = () => ({
    sidebar: screen.getByRole('complementary', { name: 'Sidebar' }),
    chat: screen.getByRole('complementary', { name: 'Chat' }),
    main: screen.getByRole('main'),
    header: screen.getByRole('banner'),
    bar: screen.getByRole('navigation', { name: 'Panels' }),
  })

  it('makes the page inert under the sidebar on a phone, and gives it back with focus on close', async () => {
    stubMatchMedia({ width: 360 })
    const user = userEvent.setup()
    renderApp({ features, fetch: me() })
    await screen.findByRole('heading', { name: 'Tasks page' })
    const menu = screen.getByRole('button', { name: 'Menu' })
    expect(Object.values(parts()).some(isInert)).toBe(false)

    await user.click(menu)
    const open = parts()
    expect([open.main, open.header, open.bar, open.chat].every(isInert)).toBe(true)
    expect(isInert(open.sidebar)).toBe(false)
    expect(open.sidebar).toHaveFocus()

    await user.keyboard('{Escape}')
    expect(Object.values(parts()).some(isInert)).toBe(false)
    expect(menu).toHaveFocus()
  })

  it('keeps the bottom bar working while the chat fills a phone, and hides the tasks behind it', async () => {
    stubMatchMedia({ width: 360 })
    const user = userEvent.setup()
    renderApp({ features, fetch: me() })
    await screen.findByRole('heading', { name: 'Tasks page' })
    const chatTab = within(parts().bar).getByRole('button', { name: 'Chat' })

    await user.click(chatTab)
    const open = parts()
    expect([open.main, open.header].every(isInert)).toBe(true)
    expect([open.bar, open.chat].some(isInert)).toBe(false)

    await user.click(within(open.bar).getByRole('button', { name: 'Tasks' }))
    expect(Object.values(parts()).some(isInert)).toBe(false)
  })

  it('makes the sidebar and the tasks inert under the chat on a tablet and returns focus to the button', async () => {
    stubMatchMedia({ width: 800 })
    const user = userEvent.setup()
    renderApp({ features, fetch: me() })
    await screen.findByRole('heading', { name: 'Tasks page' })
    const toggle = screen.getByRole('button', { name: 'Chat', expanded: false })

    await user.click(toggle)
    const open = parts()
    expect([open.sidebar, open.main, open.header].every(isInert)).toBe(true)
    expect(isInert(open.chat)).toBe(false)
    expect(open.chat).toHaveFocus()

    await user.click(within(open.chat).getByRole('button', { name: 'Close chat' }))
    expect(Object.values(parts()).some(isInert)).toBe(false)
    expect(toggle).toHaveFocus()
  })

  it('never makes anything inert once the chat has its own pane', async () => {
    stubMatchMedia({ width: 1280 })
    const user = userEvent.setup()
    renderApp({ features, fetch: me() })
    await screen.findByRole('heading', { name: 'Tasks page' })
    await user.click(screen.getByRole('button', { name: 'Chat', expanded: false }))
    expect(Object.values(parts()).some(isInert)).toBe(false)
  })
})

describe('account menu', () => {
  it('shows the email from GET /me and the theme choice, and remembers a pick', async () => {
    const user = userEvent.setup()
    renderApp({ features, fetch: fakeFetch({ 'GET /api/me': signedIn('su@example.com') }) })
    const trigger = await screen.findByRole('button', { name: 'su@example.com' })

    await user.click(trigger)
    const menu = await screen.findByRole('menu')
    await expectPieceAccessible(document.body)
    expect(within(menu).getByRole('menuitemradio', { name: 'System' })).toBeChecked()

    await user.click(within(menu).getByRole('menuitemradio', { name: 'Dark' }))
    expect(localStorage.getItem(THEME_KEY)).toBe('dark')
    expect(document.documentElement).toHaveClass('dark')
  })

  it('signs out, forgets cached data and goes to the sign-in screen', async () => {
    const user = userEvent.setup()
    const fetch = fakeFetch({
      'GET /api/me': signedIn(),
      'POST /api/auth/sign-out': () => new Response(null, { status: 204 }),
    })
    const { router, queryClient } = renderApp({ features, fetch })
    await user.click(await screen.findByRole('button', { name: 'su@example.com' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Sign out' }))

    expect(await screen.findByRole('heading', { name: 'Sign in page' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/sign-in')
    expect(fetch.calls.some((c) => c.method === 'POST' && c.path === '/api/auth/sign-out')).toBe(
      true,
    )
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
  })

  it('stays signed in and says so when sign-out fails', async () => {
    const user = userEvent.setup()
    const fetch = fakeFetch({
      'GET /api/me': signedIn(),
      'POST /api/auth/sign-out': () =>
        Response.json({ error: { code: 'FORBIDDEN_ORIGIN', message: 'No.' } }, { status: 403 }),
    })
    const { router } = renderApp({ features, fetch })
    await user.click(await screen.findByRole('button', { name: 'su@example.com' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Sign out' }))
    expect(await screen.findByText('Could not sign out')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/')
  })
})

describe('moving between views', () => {
  const me = () => fakeFetch({ 'GET /api/me': signedIn() })
  const twoViews = {
    './features/fake/index.ts': {
      ...fakeFeature,
      routes: [...fakeFeature.routes!, { path: '/later', element: <h1>Later page</h1> }],
    },
  }

  /** What a browser with view transitions does, without the picture. jsdom has none. */
  function stubViewTransitions(skipTransition = () => {}) {
    const start = vi.fn((update: () => Promise<void>) => {
      const done = Promise.resolve().then(update)
      return { ready: done, finished: done, updateCallbackDone: done, skipTransition }
    })
    Object.assign(document, { startViewTransition: start })
    return start
  }
  afterEach(() => {
    Reflect.deleteProperty(document, 'startViewTransition')
  })

  async function start() {
    const app = renderApp({ features: twoViews, fetch: me() })
    await screen.findByRole('heading', { name: 'Tasks page' })
    return app
  }

  it('cross-fades to another view, which is on the page once the move is over', async () => {
    const transition = stubViewTransitions()
    const { router } = await start()

    await act(() => router.navigate('/later'))

    expect(transition).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('heading', { name: 'Later page' })).toBeInTheDocument()
  })

  it('keeps the options of a move it fades', async () => {
    const transition = stubViewTransitions()
    const { router } = await start()

    await act(() => router.navigate('/later', { replace: true, state: { x: 1 } }))

    expect(transition).toHaveBeenCalledTimes(1)
    expect(router.state.historyAction).toBe('REPLACE')
    expect(router.state.location.state).toEqual({ x: 1 })
  })

  it('does not fade a move made while a panel covers the view', async () => {
    stubMatchMedia({ width: 360 })
    const transition = stubViewTransitions()
    const user = userEvent.setup()
    const { router } = await start()
    await user.click(screen.getByRole('button', { name: 'Menu' }))

    await act(() => router.navigate('/later'))

    expect(transition).not.toHaveBeenCalled()
    expect(screen.getByRole('heading', { name: 'Later page' })).toBeInTheDocument()
  })

  it('does not fade while a panel is still moving off the view', async () => {
    const transition = stubViewTransitions()
    const { router } = await start()
    const chat = screen.getByRole('complementary', { name: 'Chat' })
    Object.assign(chat, { getAnimations: () => [{}] })

    await act(() => router.navigate('/later'))

    expect(transition).not.toHaveBeenCalled()
    expect(screen.getByRole('heading', { name: 'Later page' })).toBeInTheDocument()
  })

  it('ends the fade when a panel opens over the view', async () => {
    const skip = vi.fn()
    stubViewTransitions(skip)
    const user = userEvent.setup()
    const { router } = await start()
    await act(() => router.navigate('/later'))
    expect(skip).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Chat', expanded: false }))

    expect(skip).toHaveBeenCalled()
  })

  it('does not fade when only the query of the view shown changes', async () => {
    const transition = stubViewTransitions()
    const { router } = await start()

    await act(() => router.navigate('/?q=milk'))
    await act(() => router.navigate({ search: '?q=bread' }))

    expect(transition).not.toHaveBeenCalled()
    expect(router.state.location.search).toBe('?q=bread')
  })

  it('just changes the view where the browser cannot cross-fade', async () => {
    expect('startViewTransition' in document).toBe(false)
    const { router } = await start()

    await act(() => router.navigate('/later'))

    expect(screen.getByRole('heading', { name: 'Later page' })).toBeInTheDocument()
  })

  it('does not cross-fade when the device asks for less motion', async () => {
    stubMatchMedia({ reducedMotion: true })
    const transition = stubViewTransitions()
    const { router } = await start()

    await act(() => router.navigate('/later'))

    expect(transition).not.toHaveBeenCalled()
    expect(screen.getByRole('heading', { name: 'Later page' })).toBeInTheDocument()
  })
})
