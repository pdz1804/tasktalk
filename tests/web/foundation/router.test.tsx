import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useQuery } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes as authRoutes } from '../../../src/web/features/auth/routes.tsx'
import { routes as taskRoutes } from '../../../src/web/features/tasks/routes.tsx'
import { apiFetch, ChunkError } from '../../../src/web/lib/api.ts'
import { invalidateMe } from '../../../src/web/lib/query.ts'
import type { Feature } from '../../../src/web/registry.ts'
import { PartBoundary } from '../../../src/web/router.tsx'
import {
  fakeFetch,
  renderApp,
  sessionGone,
  signedIn,
  stubBrowserApis,
  stubMatchMedia,
} from './helpers.tsx'

function Tasks() {
  const tasks = useQuery({
    queryKey: ['tasks'],
    queryFn: () => apiFetch<{ tasks: string[] }>('/tasks'),
  })
  return <h1>{tasks.data ? `Tasks: ${tasks.data.tasks.join(',')}` : 'Tasks loading'}</h1>
}

const features: Record<string, Feature> = {
  './features/fake/index.ts': {
    routes: [
      { path: '/', element: <Tasks /> },
      { path: '/sign-in', element: <h1>Sign in page</h1>, public: true, guest: true },
      { path: '/sign-up', element: <h1>Sign up page</h1>, public: true },
    ],
  },
}

beforeEach(() => {
  stubMatchMedia()
  stubBrowserApis()
})
afterEach(() => vi.unstubAllGlobals())

describe('route guard', () => {
  it('lets a signed-in person through', async () => {
    renderApp({
      features,
      fetch: fakeFetch({
        'GET /api/me': signedIn(),
        'GET /api/tasks': () => Response.json({ tasks: ['a'] }),
      }),
    })
    expect(await screen.findByRole('heading', { name: 'Tasks: a' })).toBeInTheDocument()
  })

  it('shows a loading state while it asks who is there', async () => {
    renderApp({
      features,
      fetch: fakeFetch({ 'GET /api/me': () => new Promise<Response>(() => {}) as never }),
    })
    expect(await screen.findByRole('status', { name: 'Loading' })).toBeInTheDocument()
  })

  it('redirects to sign-in when GET /me answers 401', async () => {
    const { router } = renderApp({ features, fetch: fakeFetch({ 'GET /api/me': sessionGone }) })
    expect(await screen.findByRole('heading', { name: 'Sign in page' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/sign-in')
  })

  it('does not ask who is there for a public route, even from a signed-out visit', async () => {
    const fetch = fakeFetch({ 'GET /api/me': sessionGone })
    renderApp({ features, fetch, path: '/sign-up' })
    expect(await screen.findByRole('heading', { name: 'Sign up page' })).toBeInTheDocument()
    expect(fetch.calls).toHaveLength(0)
  })

  it('does not loop when there is no sign-in screen to go to', async () => {
    const fetch = fakeFetch({ 'GET /api/me': sessionGone })
    renderApp({ fetch, path: '/sign-in' })
    expect(
      await screen.findByRole('heading', { name: 'Sign-in is not available' }),
    ).toBeInTheDocument()
    expect(fetch.calls.filter((c) => c.path === '/api/me')).toHaveLength(1)
  })

  it('shows an error with Try again when the server fails, and recovers on retry', async () => {
    let healthy = false
    const fetch = fakeFetch({
      'GET /api/me': () =>
        healthy
          ? signedIn()({} as never)
          : Response.json(
              { error: { code: 'INTERNAL', message: 'Something broke.' } },
              { status: 500 },
            ),
      'GET /api/tasks': () => Response.json({ tasks: ['b'] }),
    })
    renderApp({ features, fetch })
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Could not load your account')
    expect(alert).toHaveTextContent('Something broke.')

    healthy = true
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Tasks: b' })).toBeInTheDocument()
  })
})

describe('guest routes', () => {
  it('shows the form to a person who is not signed in', async () => {
    renderApp({ features, fetch: fakeFetch({ 'GET /api/me': sessionGone }), path: '/sign-in' })
    expect(await screen.findByRole('heading', { name: 'Sign in page' })).toBeInTheDocument()
  })

  it('sends a signed-in person to the start instead', async () => {
    const { router } = renderApp({
      features,
      fetch: fakeFetch({
        'GET /api/me': signedIn(),
        'GET /api/tasks': () => Response.json({ tasks: ['a'] }),
      }),
      path: '/sign-in',
    })
    expect(await screen.findByRole('heading', { name: 'Tasks: a' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/')
  })

  it('still shows the form when the server cannot say who is there', async () => {
    renderApp({
      features,
      fetch: fakeFetch({
        'GET /api/me': () =>
          Response.json({ error: { code: 'INTERNAL', message: 'Broke.' } }, { status: 500 }),
      }),
      path: '/sign-in',
    })
    expect(await screen.findByRole('heading', { name: 'Sign in page' })).toBeInTheDocument()
  })

  it('lets the next look ask again after a sign-in', async () => {
    let signed = false
    const fetch = fakeFetch({
      'GET /api/me': () => (signed ? signedIn()({} as never) : sessionGone({} as never)),
      'GET /api/tasks': () => Response.json({ tasks: ['z'] }),
    })
    const { router, queryClient } = renderApp({ features, fetch, path: '/sign-in' })
    await screen.findByRole('heading', { name: 'Sign in page' })

    signed = true
    await act(async () => {
      await invalidateMe(queryClient)
      await router.navigate('/')
    })
    expect(await screen.findByRole('heading', { name: 'Tasks: z' })).toBeInTheDocument()
  })
})

describe('a session lost in the middle of use', () => {
  it('sends the person to sign-in from any call and forgets what was cached', async () => {
    let expired = false
    const fetch = fakeFetch({
      'GET /api/me': (request) => (expired ? sessionGone(request) : signedIn()(request)),
      'GET /api/tasks': () =>
        expired
          ? Response.json(
              { error: { code: 'UNAUTHENTICATED', message: 'Sign in first.' } },
              { status: 401 },
            )
          : Response.json({ tasks: ['a'] }),
    })
    const { router, queryClient } = renderApp({ features, fetch })
    await screen.findByRole('heading', { name: 'Tasks: a' })

    expired = true
    await act(() => queryClient.invalidateQueries({ queryKey: ['tasks'] }))

    expect(await screen.findByRole('heading', { name: 'Sign in page' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/sign-in')
    await waitFor(() => expect(queryClient.getQueryData(['tasks'])).toBeUndefined())
  })

  it('leaves a person on a public screen where they are', async () => {
    const fetch = fakeFetch({
      'POST /api/auth/sign-in': () =>
        Response.json(
          { error: { code: 'INVALID_CREDENTIALS', message: 'Wrong.' } },
          { status: 401 },
        ),
    })
    const { router } = renderApp({ features, fetch, path: '/sign-up' })
    await screen.findByRole('heading', { name: 'Sign up page' })
    const failure = await apiFetch('/auth/sign-in', { method: 'POST', json: {} }).catch(
      (e: unknown) => e,
    )
    expect(failure).toMatchObject({ code: 'INVALID_CREDENTIALS' })
    expect(router.state.location.pathname).toBe('/sign-up')
  })
})

const unreachable = 'Could not reach the server. Check your connection and try again.'
const notLoaded = () => {
  throw new TypeError('Failed to fetch dynamically imported module')
}

describe('a part that is loaded when needed', () => {
  afterEach(() => {
    vi.doUnmock('../../../src/web/features/tasks/task-page.tsx')
    vi.doUnmock('../../../src/shared/auth.ts')
    vi.doUnmock('../../../src/shared/errors.ts')
    vi.doUnmock('../../../src/shared/user.ts')
    vi.doUnmock('../../../src/web/features/chat/chat-panel.tsx')
  })

  const tasksFeature = { './features/tasks/index.ts': { routes: taskRoutes } }
  const authFeature = { './features/auth/index.ts': { routes: authRoutes } }

  it('shows a loading state until a screen arrives, then the message when it cannot', async () => {
    let fail = () => {}
    vi.doMock(
      '../../../src/web/features/tasks/task-page.tsx',
      () =>
        new Promise((_resolve, reject) => {
          fail = () => reject(new TypeError('Failed to fetch dynamically imported module'))
        }),
    )
    renderApp({
      features: tasksFeature,
      path: '/inbox',
      fetch: fakeFetch({ 'GET /api/me': signedIn() }),
    })
    expect(await screen.findByRole('complementary', { name: 'Sidebar' })).toBeInTheDocument()
    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument()

    act(() => fail())
    expect(await screen.findByRole('alert')).toHaveTextContent(unreachable)
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('says so under the sign-in form when its schema cannot be loaded, and sends nothing', async () => {
    vi.doMock('../../../src/shared/auth.ts', notLoaded)
    const fetch = fakeFetch({ 'GET /api/me': sessionGone })
    renderApp({ features: authFeature, fetch, path: '/sign-in' })
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Email'), 'su@example.com')
    await user.type(screen.getByLabelText('Password'), 'long enough password')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(unreachable)
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled()
    expect(fetch.calls.map((call) => call.path)).toEqual(['/api/me'])
  })

  it.each([
    ['cannot be loaded', notLoaded],
    ['never arrives', () => new Promise<never>(() => {})],
  ])('leads to sign-in on a 401 when the zod chunk for errors %s', async (_case, chunk) => {
    vi.doMock('../../../src/shared/errors.ts', chunk)
    let expired = false
    const fetch = fakeFetch({
      'GET /api/me': (request) => (expired ? sessionGone(request) : signedIn()(request)),
      'GET /api/tasks': (request) =>
        expired ? sessionGone(request) : Response.json({ tasks: ['a'] }),
    })
    const { router, queryClient } = renderApp({ features, fetch })
    await screen.findByRole('heading', { name: 'Tasks: a' })

    expired = true
    await act(() => queryClient.invalidateQueries({ queryKey: ['tasks'] }))

    expect(await screen.findByRole('heading', { name: 'Sign in page' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/sign-in')
    await waitFor(() => expect(queryClient.getQueryData(['tasks'])).toBeUndefined())
  })

  it.each([
    ['cannot be loaded', notLoaded],
    ['never arrives', () => new Promise<never>(() => {})],
  ])('shows why a sign-in was refused when the zod chunk for errors %s', async (_case, chunk) => {
    vi.doMock('../../../src/shared/errors.ts', chunk)
    const fetch = fakeFetch({
      'GET /api/me': sessionGone,
      'POST /api/auth/sign-in': () =>
        Response.json(
          { error: { code: 'INVALID_CREDENTIALS', message: 'Incorrect email or password.' } },
          { status: 401 },
        ),
    })
    renderApp({ features: authFeature, fetch, path: '/sign-in' })
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Email'), 'su@example.com')
    await user.type(screen.getByLabelText('Password'), 'long enough password')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect email or password.')
  })

  it('sends nothing when the form was left while its schema was loading', async () => {
    let release = () => {}
    vi.doMock(
      '../../../src/shared/auth.ts',
      () =>
        new Promise((resolve) => {
          release = () => resolve(vi.importActual('../../../src/shared/auth.ts'))
        }),
    )
    const fetch = fakeFetch({ 'GET /api/me': sessionGone })
    const { router } = renderApp({ features: authFeature, fetch, path: '/sign-in' })
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Email'), 'su@example.com')
    await user.type(screen.getByLabelText('Password'), 'long enough password')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    await act(async () => {
      await router.navigate('/sign-up')
    })

    await act(async () => {
      release()
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    expect(fetch.calls.filter((call) => call.method === 'POST')).toEqual([])
  })

  it('reloads the page on Try again when the account schema did not arrive', async () => {
    vi.doMock('../../../src/shared/user.ts', notLoaded)
    const reload = vi.fn()
    vi.stubGlobal('location', { reload })
    renderApp({ features, fetch: fakeFetch({ 'GET /api/me': signedIn() }) })
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Try again' }))
    expect(reload).toHaveBeenCalledOnce()
  })

  it('reloads the page on Try again when a part did not arrive', async () => {
    const reload = vi.fn()
    vi.stubGlobal('location', { reload })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const Missing = () => {
      throw new ChunkError()
    }
    render(
      <PartBoundary>
        <Missing />
      </PartBoundary>,
    )
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }))
    expect(reload).toHaveBeenCalledOnce()
    vi.mocked(console.error).mockRestore()
  })

  it('passes any other error on instead of calling it a lost connection', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const Broken = () => {
      throw new Error('a bug in a screen')
    }
    expect(() =>
      render(
        <PartBoundary>
          <Broken />
        </PartBoundary>,
      ),
    ).toThrow('a bug in a screen')
    vi.mocked(console.error).mockRestore()
  })

  it('redirects a signed-out visit even when the account schema cannot be loaded', async () => {
    vi.doMock('../../../src/shared/user.ts', notLoaded)
    renderApp({ features, fetch: fakeFetch({ 'GET /api/me': sessionGone }) })
    expect(await screen.findByRole('heading', { name: 'Sign in page' })).toBeInTheDocument()
  })

  it('says so when the account schema cannot be loaded for a signed-in person', async () => {
    vi.doMock('../../../src/shared/user.ts', notLoaded)
    renderApp({ features, fetch: fakeFetch({ 'GET /api/me': signedIn() }) })
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Could not load your account')
    expect(alert).toHaveTextContent(unreachable)
  })

  it('is fetched ahead for the chat and the sign-in schema once the browser is idle', async () => {
    const idle: (() => void)[] = []
    vi.stubGlobal('requestIdleCallback', (run: () => void) => idle.push(run))
    const chat = vi.fn(() => ({ ChatPanel: () => null }))
    const schemas = vi.fn(() => ({}))
    vi.doMock('../../../src/web/features/chat/chat-panel.tsx', chat)
    vi.doMock('../../../src/shared/auth.ts', schemas)
    vi.resetModules()
    await import('../../../src/web/features/chat/index.ts')
    await import('../../../src/web/features/auth/screens.ts')
    expect(chat).not.toHaveBeenCalled()
    expect(schemas).not.toHaveBeenCalled()

    idle.forEach((run) => run())
    await waitFor(() => expect(chat).toHaveBeenCalled())
    await waitFor(() => expect(schemas).toHaveBeenCalled())
  })
})
