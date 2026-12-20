import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, vi } from 'vitest'
import { routes as settingsRoutes } from '../../../src/web/features/settings/index.ts'
import { ApiError } from '../../../src/web/lib/api.ts'
import {
  fakeFetch,
  freshQueryClient,
  renderApp,
  sessionGone,
  signedIn,
  stubBrowserApis,
  stubMatchMedia,
} from '../foundation/helpers.tsx'

export const features = {
  settings: { routes: settingsRoutes },
  page: {
    routes: [
      { path: '/', element: <h1>Home screen</h1> },
      { path: '/sign-in', element: <h1>Sign in</h1>, public: true, guest: true },
    ],
  },
}

export const sessionsFixture = [
  {
    id: 's-current',
    createdAt: '2026-12-01T10:00:00.000Z',
    renewedAt: '2026-12-19T10:00:00.000Z',
    current: true,
  },
  {
    id: 's-other',
    createdAt: '2026-11-01T09:00:00.000Z',
    renewedAt: '2026-12-18T09:00:00.000Z',
    current: false,
  },
]

export const failure = (status: number, code: string, message: string, fields?: object) => () =>
  Response.json({ error: { code, message, ...(fields ? { fields } : {}) } }, { status })

export const timedOut = (): never => {
  throw new ApiError(0, 'TIMEOUT', 'The request took too long. Try again.')
}

export const noContent = () => new Response(null, { status: 204 })

// The settings route loads a lazy chunk, which can take longer than the default one second on a
// busy test runner.
export const LAZY_ROUTE_TIMEOUT = 20_000

type Handlers = Parameters<typeof fakeFetch>[0]

export function setUpBrowser(): void {
  beforeEach(() => {
    stubMatchMedia({ width: 1280 })
    stubBrowserApis()
    localStorage.clear()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })
}

export function setUp(handlers: Handlers = {}, path = '/settings') {
  const fetch = fakeFetch({
    'GET /api/me': signedIn('su@example.com'),
    'GET /api/auth/sessions': () => Response.json({ sessions: sessionsFixture }),
    ...handlers,
  })
  const queryClient = freshQueryClient()
  const view = renderApp({ features, path, fetch, queryClient })
  const user = userEvent.setup()
  return { ...view, fetch, user, queryClient }
}

/** A me handler that answers signed in until `end()` is called. */
export function session() {
  let ended = false
  return {
    handler: (request: { url: URL; method: string; body: unknown; headers: Headers }) =>
      ended ? sessionGone(request) : signedIn('su@example.com')(request),
    end: () => {
      ended = true
    },
  }
}

export async function openSettings(handlers: Handlers = {}) {
  const view = setUp(handlers)
  await screen.findByRole(
    'heading',
    { level: 1, name: 'Settings' },
    { timeout: LAZY_ROUTE_TIMEOUT },
  )
  return view
}

export function section(name: string): ReturnType<typeof within> {
  const heading = screen.getByRole('heading', { level: 2, name })
  const found = heading.closest('section')
  if (!found) throw new Error(`No section for ${name}`)
  return within(found)
}

export function stubDownloads() {
  const saved: { href: string; download: string }[] = []
  const blobs: Blob[] = []
  const revokedAfterMicrotasks: number[] = []
  const originalCreate: typeof URL.createObjectURL | undefined = URL.createObjectURL
  const originalRevoke: typeof URL.revokeObjectURL | undefined = URL.revokeObjectURL
  const createObjectURL = vi.fn((blob: Blob) => {
    blobs.push(blob)
    return 'blob:mock-url'
  })
  const revokeObjectURL = vi.fn()
  Object.assign(URL, { createObjectURL, revokeObjectURL })
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push({
      href: this.getAttribute('href') ?? '',
      download: this.getAttribute('download') ?? '',
    })
    // Records whether the blob URL was revoked in the same synchronous task as the click.
    queueMicrotask(() => revokedAfterMicrotasks.push(revokeObjectURL.mock.calls.length))
  })
  const restore = () => {
    if (originalCreate) URL.createObjectURL = originalCreate
    else Reflect.deleteProperty(URL, 'createObjectURL')
    if (originalRevoke) URL.revokeObjectURL = originalRevoke
    else Reflect.deleteProperty(URL, 'revokeObjectURL')
  }
  return { saved, blobs, revokedAfterMicrotasks, createObjectURL, revokeObjectURL, restore }
}
