import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '../../../src/web/features/auth/index.ts'
import { SIGN_IN_PATH } from '../../../src/web/router.tsx'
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
  stubMatchMedia()
  stubBrowserApis()
})
afterEach(() => vi.unstubAllGlobals())

const features = {
  auth: { routes },
  home: { routes: [{ path: '/', element: <h1>Home screen</h1> }] },
}

const refusal = (status: number, code: string, message: string, fields?: object) => () =>
  Response.json({ error: { code, message, fields } }, { status })

/** A server where nobody is signed in until a sign-in or sign-up is accepted. */
function server(post: Record<string, () => Response> = {}) {
  let session = false
  const accept = (status: number) => () => {
    session = true
    return Response.json({ user: { id: 'u1', email: 'sam@example.com' } }, { status })
  }
  return fakeFetch({
    'GET /api/me': (request) => (session ? signedIn('sam@example.com') : sessionGone)(request),
    'POST /api/auth/sign-in': accept(200),
    'POST /api/auth/sign-up': accept(201),
    ...post,
  })
}

async function open(path: string, fetch = server()) {
  const view = renderApp({ features, path, fetch })
  await screen.findByRole('button', { name: /sign in|create account/i })
  return { ...view, fetch, user: userEvent.setup() }
}

const emailBox = () => screen.getByLabelText('Email')
const passwordBox = () => screen.getByLabelText('Password')
const posts = (fetch: ReturnType<typeof server>) =>
  fetch.calls.filter((call) => call.method === 'POST')

async function fill(user: ReturnType<typeof userEvent.setup>, email: string, password: string) {
  if (email) await user.type(emailBox(), email)
  if (password) await user.type(passwordBox(), password)
}

describe.each([
  { path: '/sign-in', heading: 'Sign in', button: 'Sign in', endpoint: '/api/auth/sign-in' },
  {
    path: '/sign-up',
    heading: 'Create your account',
    button: 'Create account',
    endpoint: '/api/auth/sign-up',
  },
])('$path', ({ path, heading, button, endpoint }) => {
  it('shows a labelled, accessible form', async () => {
    const { container } = await open(path)
    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeInTheDocument()
    expect(emailBox()).toHaveAttribute('autocomplete', 'email')
    expect(passwordBox()).toHaveAttribute('type', 'password')
    await expectNoViolations(container)
  })

  it('sends the details with the Enter key and goes to the start', async () => {
    const { user, fetch, router } = await open(path)
    await fill(user, ' Sam@Example.com ', 'made-up-pass{Enter}')

    expect(await screen.findByRole('heading', { name: 'Home screen' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/')
    expect(posts(fetch)).toEqual([
      expect.objectContaining({
        path: endpoint,
        body: { email: 'sam@example.com', password: 'made-up-pass' },
      }),
    ])
  })

  it('refuses a bad address with the shared message and calls nothing', async () => {
    const { user, fetch, container } = await open(path)
    await fill(user, 'not-an-address', 'made-up-pass')
    await user.click(screen.getByRole('button', { name: button }))

    expect(emailBox()).toHaveAccessibleDescription('Enter a valid email address.')
    expect(emailBox()).toBeInvalid()
    expect(emailBox()).toHaveFocus()
    expect(posts(fetch)).toEqual([])
    await expectNoViolations(container)

    await user.type(emailBox(), '@example.com')
    expect(emailBox()).toBeValid()
  })

  it('shows the rate limit as try again later and keeps what was typed', async () => {
    const limited = refusal(429, 'RATE_LIMITED', 'Too many attempts.')
    const { user, router } = await open(path, server({ [`POST ${endpoint}`]: limited }))
    await fill(user, 'sam@example.com', 'made-up-pass{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent(/try again later/i)
    expect(emailBox()).toHaveValue('sam@example.com')
    expect(passwordBox()).toHaveValue('made-up-pass')
    expect(screen.getByRole('button', { name: button })).toBeEnabled()
    expect(router.state.location.pathname).toBe(path)
  })

  it('says so when the server cannot be reached', async () => {
    const offline = () => {
      throw new TypeError('offline')
    }
    const { user } = await open(path, server({ [`POST ${endpoint}`]: offline }))
    await fill(user, 'sam@example.com', 'made-up-pass{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not reach the server/i)
  })

  it('disables the button while the request runs, so it is sent once', async () => {
    const fetch = server()
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const slow = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') await gate
      return fetch(input, init)
    })
    renderApp({ features, path, fetch: slow })
    const user = userEvent.setup()
    await screen.findByRole('button', { name: button })
    await fill(user, 'sam@example.com', 'made-up-pass{Enter}')

    expect(screen.getByRole('button', { name: /…$/ })).toBeDisabled()
    await user.type(passwordBox(), '{Enter}')
    release()
    await screen.findByRole('heading', { name: 'Home screen' })
    expect(posts(fetch)).toHaveLength(1)
  })

  it('sends a signed-in person to the start', async () => {
    const { router } = renderApp({
      features,
      path,
      fetch: fakeFetch({ 'GET /api/me': signedIn('sam@example.com') }),
    })
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
  })
})

describe('sign-up', () => {
  it('asks for a password of the allowed length', async () => {
    const { user, fetch } = await open('/sign-up')
    expect(passwordBox()).toHaveAccessibleDescription('8 to 128 characters.')
    await fill(user, 'sam@example.com', 'short{Enter}')

    expect(passwordBox()).toHaveAccessibleDescription(
      'Use at least 8 characters. 8 to 128 characters.',
    )
    expect(passwordBox()).toHaveFocus()
    expect(posts(fetch)).toEqual([])
  })

  it('shows every missing field at once', async () => {
    const { user } = await open('/sign-up')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(emailBox()).toHaveAccessibleDescription('Enter a valid email address.')
    expect(passwordBox()).toHaveAccessibleDescription(/use at least 8 characters/i)
  })

  it('puts a taken address next to the email field', async () => {
    const taken = refusal(409, 'EMAIL_TAKEN', 'An account with this email already exists.', {
      email: 'This email is already in use.',
    })
    const { user } = await open('/sign-up', server({ 'POST /api/auth/sign-up': taken }))
    await fill(user, 'sam@example.com', 'made-up-pass{Enter}')

    await waitFor(() =>
      expect(emailBox()).toHaveAccessibleDescription('This email is already in use.'),
    )
    expect(emailBox()).toHaveFocus()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('puts server validation messages next to their fields', async () => {
    const invalid = refusal(400, 'VALIDATION_ERROR', 'Some fields are not valid.', {
      password: 'Choose another password.',
    })
    const { user } = await open('/sign-up', server({ 'POST /api/auth/sign-up': invalid }))
    await fill(user, 'sam@example.com', 'made-up-pass{Enter}')
    await waitFor(() =>
      expect(passwordBox()).toHaveAccessibleDescription(/choose another password/i),
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('sign-in', () => {
  it('is registered where the app sends people without a session', async () => {
    expect(routes.map((route) => route.path)).toContain(SIGN_IN_PATH)
    const { router } = renderApp({ features, path: '/', fetch: server() })
    await waitFor(() => expect(router.state.location.pathname).toBe(SIGN_IN_PATH))
  })

  it('asks for a password', async () => {
    const { user } = await open('/sign-in')
    await fill(user, 'sam@example.com', '')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(passwordBox()).toHaveAccessibleDescription('Enter your password.')
  })

  it('shows a refused sign-in for the whole form, not for one field', async () => {
    const wrong = refusal(401, 'INVALID_CREDENTIALS', 'Incorrect email or password.')
    const { user, container, router } = await open(
      '/sign-in',
      server({ 'POST /api/auth/sign-in': wrong }),
    )
    await fill(user, 'sam@example.com', 'wrong-pass{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect email or password.')
    expect(emailBox()).toBeValid()
    expect(passwordBox()).toBeValid()
    expect(passwordBox()).toHaveFocus()
    expect(router.state.location.pathname).toBe('/sign-in')
    await expectNoViolations(container)
  })

  it('leads to sign-up and back with a fresh form', async () => {
    const { user, router } = await open('/sign-in')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    await user.click(screen.getByRole('link', { name: 'Create an account' }))

    await screen.findByRole('button', { name: 'Create account' })
    expect(router.state.location.pathname).toBe('/sign-up')
    expect(emailBox()).toBeValid()
    await user.click(screen.getByRole('link', { name: 'Sign in' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'))
  })
})

describe.each(['/sign-up/', '/Sign-Up'])('sign-up opened as %s without a session', (path) => {
  it('stays on the sign-up screen', async () => {
    const { router, fetch } = await open(path)
    // The lost session is reported while /me is answered, before the form is shown.
    expect(fetch.calls.map((call) => call.path)).toContain('/api/me')
    expect(router.state.location.pathname).toBe(path)
    expect(
      screen.getByRole('heading', { level: 1, name: 'Create your account' }),
    ).toBeInTheDocument()
  })
})

describe('a field error', () => {
  it('is announced even when the cursor is already in the field', async () => {
    const { user } = await open('/sign-up')
    // A screen reader only announces changes to a region that was there before them.
    const region = passwordBox().parentElement?.querySelector('[aria-live="polite"]')
    expect(region).toBeInTheDocument()
    expect(region).toBeEmptyDOMElement()

    await fill(user, 'sam@example.com', 'short{Enter}')

    expect(passwordBox()).toHaveFocus()
    expect(region).toHaveTextContent('Use at least 8 characters.')
  })
})
