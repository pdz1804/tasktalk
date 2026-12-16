import { QueryClient } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { vi } from 'vitest'
import { axe } from 'vitest-axe'
import { App } from '../../../src/web/app.tsx'
import { shouldRetry } from '../../../src/web/lib/query.ts'
import { buildRegistry } from '../../../src/web/registry.ts'
import type { Feature, Registry } from '../../../src/web/registry.ts'
import { buildRoutes } from '../../../src/web/router.tsx'

/** jsdom has no `matchMedia`; this gives tests one they can flip, with the change events a browser sends. */
export function stubMatchMedia(
  initial: { dark?: boolean; reducedMotion?: boolean; width?: number } = {},
) {
  const state = {
    dark: initial.dark ?? false,
    reducedMotion: initial.reducedMotion ?? false,
    width: initial.width ?? 360,
  }
  const lists = new Set<{ query: string; listeners: Set<() => void> }>()
  const matches = (query: string) => {
    const minWidth = /\(min-width:\s*([\d.]+)(rem|px)\)/.exec(query)
    if (minWidth) return state.width >= Number(minWidth[1]) * (minWidth[2] === 'rem' ? 16 : 1)
    return (
      (query.includes('prefers-color-scheme: dark') && state.dark) ||
      (query.includes('prefers-reduced-motion: reduce') && state.reducedMotion)
    )
  }

  vi.stubGlobal('matchMedia', (query: string) => {
    const entry = { query, listeners: new Set<() => void>() }
    lists.add(entry)
    return {
      media: query,
      get matches() {
        return matches(query)
      },
      addEventListener: (_type: string, listener: () => void) => entry.listeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) =>
        entry.listeners.delete(listener),
    }
  })

  return {
    setDark(dark: boolean) {
      state.dark = dark
      lists.forEach((entry) => entry.listeners.forEach((listener) => listener()))
    },
  }
}

/** What Radix pieces call in a browser and jsdom lacks. */
export function stubBrowserApis() {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', ResizeObserverStub)
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.setPointerCapture ??= () => {}
  Element.prototype.releasePointerCapture ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
}

type Handler = (request: { url: URL; method: string; body: unknown; headers: Headers }) => Response

/** A `fetch` that answers by "METHOD /path" and records what it was asked. */
export function fakeFetch(handlers: Record<string, Handler>) {
  const calls: { method: string; path: string; headers: Headers; body: unknown }[] = []
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')
    const method = (init?.method ?? 'GET').toUpperCase()
    const headers = new Headers(init?.headers)
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined
    calls.push({ method, path: url.pathname, headers, body })
    const handler = handlers[`${method} ${url.pathname}`]
    if (!handler)
      return Response.json({ error: { code: 'NOT_FOUND', message: 'No route.' } }, { status: 404 })
    return handler({ url, method, body, headers })
  })
  return Object.assign(fn, { calls })
}

export const signedIn =
  (email = 'su@example.com'): Handler =>
  () =>
    Response.json({ user: { id: 'u1', email } })
export const sessionGone: Handler = () =>
  Response.json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in first.' } }, { status: 401 })

export function freshQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: shouldRetry, retryDelay: 0, refetchOnWindowFocus: false } },
  })
}

export function renderApp(options: {
  features?: Record<string, Feature>
  path?: string
  fetch: typeof fetch
  queryClient?: QueryClient
}) {
  vi.stubGlobal('fetch', options.fetch)
  const registry: Registry = buildRegistry(options.features ?? {})
  const router = createMemoryRouter(buildRoutes(registry), {
    initialEntries: [options.path ?? '/'],
  })
  const queryClient = options.queryClient ?? freshQueryClient()
  const result = render(<App registry={registry} router={router} queryClient={queryClient} />)
  return { ...result, router, queryClient, registry }
}

/**
 * Axe on a piece of a page (a menu, a list box): the whole-page rule "content must sit in a
 * landmark" does not apply to something that Radix portals to the end of the body.
 */
export async function expectPieceAccessible(node: Element): Promise<void> {
  const results = await axe(node, {
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  })
  if (results.violations.length > 0) {
    const lines = results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length} node(s))`)
    throw new Error(`axe found ${results.violations.length} violation(s):\n${lines.join('\n')}`)
  }
}
