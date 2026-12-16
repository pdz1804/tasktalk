import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useQuery } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiFetch } from '../../../src/web/lib/api.ts'
import { invalidateMe } from '../../../src/web/lib/query.ts'
import type { Feature } from '../../../src/web/registry.ts'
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
