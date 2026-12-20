import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '../../../src/web/features/auth/index.ts'
import { ApiError } from '../../../src/web/lib/api.ts'
import { expectNoViolations } from '../../helpers/axe.ts'
import {
  fakeFetch,
  renderApp,
  sessionGone,
  signedIn,
  stubBrowserApis,
  stubMatchMedia,
} from '../foundation/helpers.tsx'

beforeEach(() => {
  stubMatchMedia({ width: 1280 })
  stubBrowserApis()
})
afterEach(() => vi.unstubAllGlobals())

const features = {
  auth: { routes },
  home: { routes: [{ path: '/', element: <h1>Home screen</h1> }] },
}

const timedOut = (): never => {
  throw new ApiError(0, 'TIMEOUT', 'The request took too long. Try again.')
}

async function open(path: string, fetch: typeof globalThis.fetch) {
  const view = renderApp({ features, path, fetch })
  await screen.findByRole('button', { name: /sign in|create account/i })
  return { ...view, fetch, user: userEvent.setup() }
}

const emailBox = () => screen.getByLabelText('Email')
const passwordBox = () => screen.getByLabelText('Password')

describe.each([
  {
    mode: 'sign-in',
    path: '/sign-in',
    button: 'Sign in',
    endpoint: '/api/auth/sign-in',
  },
  {
    mode: 'sign-up',
    path: '/sign-up',
    button: 'Create account',
    endpoint: '/api/auth/sign-up',
  },
])('$mode timeout recovery', ({ path, button, endpoint }) => {
  it('keeps typed values, checks /me on Try again and never replays the write automatically', async () => {
    const fetch = fakeFetch({
      'GET /api/me': sessionGone,
      [`POST ${endpoint}`]: timedOut,
    })
    const { user, router } = await open(path, fetch)
    await user.type(emailBox(), 'sam@example.com')
    await user.type(passwordBox(), 'made-up-pass{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent(/do not know whether it worked/i)
    expect(emailBox()).toHaveValue('sam@example.com')
    expect(passwordBox()).toHaveValue('made-up-pass')
    expect(screen.getByRole('button', { name: button })).toBeDisabled()
    expect(fetch.calls.filter((call) => call.method === 'POST')).toHaveLength(1)
    expect(fetch.calls.filter((call) => call.path === '/api/me')).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/not signed in yet/i))
    expect(fetch.calls.filter((call) => call.path === '/api/me')).toHaveLength(2)
    expect(fetch.calls.filter((call) => call.method === 'POST')).toHaveLength(1)
    expect(router.state.location.pathname).toBe(path)
    expect(emailBox()).toHaveValue('sam@example.com')
    expect(passwordBox()).toHaveValue('made-up-pass')
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: button })).toBeEnabled()

    await user.click(screen.getByRole('button', { name: button }))
    await waitFor(() =>
      expect(fetch.calls.filter((call) => call.method === 'POST')).toHaveLength(2),
    )
  })

  it('goes to the start when /me shows the timed-out request did succeed', async () => {
    let session = false
    const fetch = fakeFetch({
      'GET /api/me': (request) => (session ? signedIn('sam@example.com') : sessionGone)(request),
      [`POST ${endpoint}`]: () => {
        session = true
        return timedOut()
      },
    })
    const { user, router } = await open(path, fetch)
    await user.type(emailBox(), 'sam@example.com')
    await user.type(passwordBox(), 'made-up-pass{Enter}')
    await screen.findByRole('alert')

    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Home screen' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/')
    expect(fetch.calls.filter((call) => call.method === 'POST')).toHaveLength(1)
  })
})

describe('auth timeout check failure', () => {
  it('keeps Try again and the typed values when /me cannot be reached', async () => {
    let meCalls = 0
    const fetch = fakeFetch({
      'GET /api/me': (request) => {
        meCalls += 1
        if (meCalls === 1) return sessionGone(request)
        throw new TypeError('offline')
      },
      'POST /api/auth/sign-in': timedOut,
    })
    const { user } = await open('/sign-in', fetch)
    await user.type(emailBox(), 'sam@example.com')
    await user.type(passwordBox(), 'made-up-pass{Enter}')
    await screen.findByRole('alert')

    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      const alert = screen.getByRole('alert')
      expect(alert).toHaveTextContent(/do not know whether it worked/i)
      expect(alert).toHaveTextContent(/Could not check your account/i)
    })
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled()
    expect(emailBox()).toHaveValue('sam@example.com')
    expect(passwordBox()).toHaveValue('made-up-pass')
    expect(fetch.calls.filter((call) => call.method === 'POST')).toHaveLength(1)
  })

  it('has no accessibility violations in the timed-out state in dark mode', async () => {
    stubMatchMedia({ width: 1280, dark: true })
    const fetch = fakeFetch({
      'GET /api/me': sessionGone,
      'POST /api/auth/sign-in': timedOut,
    })
    const { user, container } = await open('/sign-in', fetch)
    await user.type(emailBox(), 'sam@example.com')
    await user.type(passwordBox(), 'made-up-pass{Enter}')
    await screen.findByRole('alert')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    await expectNoViolations(container)
  })
})
