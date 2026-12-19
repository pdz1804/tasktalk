import { QueryClient } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { localDate } from '../../../src/shared/dates.ts'
import {
  ApiError,
  CLIENT_DEADLINE_MS,
  apiSend,
  createApi,
  setUnauthenticatedHandler,
  todayParam,
} from '../../../src/web/lib/api.ts'
import { createDialogBus, dialogBus, useDialogRequestOf } from '../../../src/web/lib/dialog-bus.ts'
import { HIGHLIGHT_MS, createHighlightStore } from '../../../src/web/lib/highlight.ts'
import { invalidateAll, queryKeys, shouldRetry } from '../../../src/web/lib/query.ts'
import { scrollBehavior } from '../../../src/web/lib/use-media-query.ts'
import { fakeFetch, stubMatchMedia } from './helpers.tsx'

const stylesheet = resolve(process.cwd(), 'src/web/styles/index.css')

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('api client', () => {
  const unauthenticated = { error: { code: 'UNAUTHENTICATED', message: 'Sign in first.' } }

  it('calls the typed client and apiFetch through the same fetch, adding no header of its own', async () => {
    const fetch = fakeFetch({
      'GET /api/health': () => Response.json({ ok: true }),
      'GET /api/me': () => Response.json({ user: { id: 'u', email: 'a@b.c' } }),
    })
    const { client, apiFetch } = createApi({ fetch })

    const health = await client.api.health.$get()
    expect(await health.json()).toEqual({ ok: true })
    await apiFetch('/me')

    expect(fetch.calls.map((call) => call.path)).toEqual(['/api/health', '/api/me'])
    expect([...fetch.calls[1]!.headers.keys()]).toEqual([])
  })

  it('offers the browser local date as the `today` the server asks for', () => {
    expect(todayParam()).toEqual({ today: localDate() })
  })

  it('exposes one fetch for anything that streams, with the same lost-session and network handling', async () => {
    const onUnauthenticated = vi.fn()
    const gone = createApi({
      fetch: fakeFetch({
        'POST /api/chat': () => Response.json(unauthenticated, { status: 401 }),
      }),
      onUnauthenticated,
    })
    const response = await gone.send('/api/chat', { method: 'POST', body: '{}' })
    expect(response.status).toBe(401)
    expect(await response.json()).toEqual(unauthenticated) // the body is still readable
    expect(onUnauthenticated).toHaveBeenCalledTimes(1)

    const live = createApi({
      fetch: fakeFetch({ 'POST /api/chat': () => new Response('data: hi\n\n') }),
    })
    expect(await (await live.send('/api/chat', { method: 'POST' })).text()).toBe('data: hi\n\n')

    const offline = createApi({
      fetch: vi.fn().mockRejectedValue(new TypeError('Failed to fetch')),
    })
    await expect(offline.send('/api/chat')).rejects.toMatchObject({ code: 'NETWORK' })
  })

  it('exports the shared apiSend, which sends a lost session on a non-credentials route to the handler', async () => {
    const handler = vi.fn()
    setUnauthenticatedHandler(handler)
    vi.stubGlobal(
      'fetch',
      fakeFetch({ 'POST /api/chat': () => Response.json(unauthenticated, { status: 401 }) }),
    )
    const response = await apiSend('/api/chat', { method: 'POST' })
    expect(response.status).toBe(401)
    expect(handler).toHaveBeenCalledTimes(1)
    setUnauthenticatedHandler(() => {})
  })

  it('lets a cancelled request stay a cancellation', async () => {
    const aborted = new DOMException('Aborted', 'AbortError')
    const { send } = createApi({ fetch: vi.fn().mockRejectedValue(aborted) })
    await expect(send('/api/chat')).rejects.toBe(aborted)
  })

  it('times out ordinary requests before headers arrive', async () => {
    vi.useFakeTimers()
    const fetch = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          )
        }),
    )
    const { apiFetch } = createApi({ fetch })
    const promise = apiFetch('/tasks')
    const assertion = expect(promise).rejects.toMatchObject({ status: 0, code: 'TIMEOUT' })
    await vi.advanceTimersByTimeAsync(CLIENT_DEADLINE_MS)
    await assertion
  })

  it('times out ordinary requests while reading the response body', async () => {
    vi.useFakeTimers()
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"partial":'))
      },
    })
    const fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } }),
      )
    const { apiFetch } = createApi({ fetch })
    const promise = apiFetch('/tasks')
    const assertion = expect(promise).rejects.toMatchObject({ status: 0, code: 'TIMEOUT' })
    await vi.advanceTimersByTimeAsync(CLIENT_DEADLINE_MS)
    await assertion
  })

  it('keeps caller cancellation distinct from timeout before headers and during body reads', async () => {
    const beforeHeaders = createApi({
      fetch: vi.fn(
        (_input: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError')),
            )
          }),
      ),
    })
    const first = new AbortController()
    const firstCall = beforeHeaders.apiFetch('/tasks', { signal: first.signal })
    first.abort()
    await expect(firstCall).rejects.toMatchObject({ name: 'AbortError' })

    const duringBody = createApi({
      fetch: vi.fn().mockResolvedValue(
        new Response(new ReadableStream<Uint8Array>({}), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    })
    const second = new AbortController()
    const secondCall = duringBody.apiFetch('/tasks', { signal: second.signal })
    await Promise.resolve()
    second.abort()
    await expect(secondCall).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('does not apply the 15-second client deadline to the /api/chat stream', async () => {
    vi.useFakeTimers()
    let seenSignal: AbortSignal | null | undefined
    const fetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      seenSignal = init?.signal
      return new Promise<Response>((resolve) => {
        setTimeout(() => resolve(new Response('data: ok\n\n')), CLIENT_DEADLINE_MS + 1000)
      })
    })
    const { send } = createApi({ fetch })
    const promise = send('/api/chat', { method: 'POST', body: '{}' })
    await vi.advanceTimersByTimeAsync(CLIENT_DEADLINE_MS + 1000)
    const response = await promise
    expect(seenSignal).toBeUndefined()
    expect(await response.text()).toBe('data: ok\n\n')
  })

  it('does not wrap a 204 response with a body', async () => {
    const fetch = fakeFetch({ 'DELETE /api/tasks/1': () => new Response(null, { status: 204 }) })
    const response = await createApi({ fetch }).send('/api/tasks/1', { method: 'DELETE' })
    expect(response.status).toBe(204)
  })

  it('sends a JSON body with its content type', async () => {
    const fetch = fakeFetch({
      'POST /api/things': ({ body }) => Response.json(body, { status: 201 }),
    })
    const result = await createApi({ fetch }).apiFetch('/things', {
      method: 'POST',
      json: { a: 1 },
    })
    expect(result).toEqual({ a: 1 })
    expect(fetch.calls[0]?.headers.get('Content-Type')).toBe('application/json')
  })

  it('returns undefined for 204', async () => {
    const fetch = fakeFetch({ 'DELETE /api/things/1': () => new Response(null, { status: 204 }) })
    await expect(
      createApi({ fetch }).apiFetch('/things/1', { method: 'DELETE' }),
    ).resolves.toBeUndefined()
  })

  it('maps an error body to an ApiError with its code, message and field messages', async () => {
    const fetch = fakeFetch({
      'POST /api/x': () =>
        Response.json(
          {
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Check the form.',
              fields: { title: 'Too long' },
            },
          },
          { status: 400 },
        ),
    })
    const error = await createApi({ fetch })
      .apiFetch('/x', { method: 'POST' })
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
      message: 'Check the form.',
      fields: { title: 'Too long' },
    })
  })

  it('maps a body that is not an error body to a generic error', async () => {
    const fetch = fakeFetch({
      'GET /api/x': () => new Response('<html>oops</html>', { status: 502 }),
    })
    const error = await createApi({ fetch })
      .apiFetch('/x')
      .catch((e: unknown) => e)
    expect(error).toMatchObject({ status: 502, code: 'UNKNOWN' })
  })

  it('maps a lost network to a readable error', async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    const error = await createApi({ fetch })
      .apiFetch('/x')
      .catch((e: unknown) => e)
    expect(error).toMatchObject({ status: 0, code: 'NETWORK' })
    expect((error as Error).message).toMatch(/Could not reach the server/)
  })

  it('reports a lost session once per answer, for typed and untyped calls', async () => {
    const onUnauthenticated = vi.fn()
    const fetch = fakeFetch({
      'GET /api/me': () => Response.json(unauthenticated, { status: 401 }),
      'GET /api/health': () => Response.json(unauthenticated, { status: 401 }),
    })
    const { client, apiFetch } = createApi({ fetch, onUnauthenticated })

    await expect(apiFetch('/me')).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED' })
    expect(onUnauthenticated).toHaveBeenCalledTimes(1)
    await client.api.health.$get()
    expect(onUnauthenticated).toHaveBeenCalledTimes(2)
  })

  it('lets a refused sign-in reach its form instead of reporting a lost session', async () => {
    const onUnauthenticated = vi.fn()
    const fetch = fakeFetch({
      'POST /api/auth/sign-in': () =>
        Response.json(
          { error: { code: 'INVALID_CREDENTIALS', message: 'Wrong.' } },
          { status: 401 },
        ),
    })
    const error = await createApi({ fetch, onUnauthenticated })
      .apiFetch('/auth/sign-in', { method: 'POST', json: {} })
      .catch((e: unknown) => e)
    expect(error).toMatchObject({ code: 'INVALID_CREDENTIALS' })
    expect(onUnauthenticated).not.toHaveBeenCalled()
  })

  it('unwraps a typed call: the body on success, an ApiError on failure', async () => {
    const ok = createApi({
      fetch: fakeFetch({ 'GET /api/health': () => Response.json({ ok: true }) }),
    })
    await expect(ok.unwrap(await ok.client.api.health.$get())).resolves.toEqual({ ok: true })

    const failing = createApi({
      fetch: fakeFetch({
        'GET /api/health': () =>
          Response.json({ error: { code: 'INTERNAL', message: 'Broke.' } }, { status: 500 }),
      }),
    })
    await expect(failing.unwrap(await failing.client.api.health.$get())).rejects.toMatchObject({
      code: 'INTERNAL',
    })
  })
})

describe('query client', () => {
  it('retries a server fault twice and a refused request never', () => {
    expect(shouldRetry(0, new ApiError(500, 'INTERNAL', 'x'))).toBe(true)
    expect(shouldRetry(2, new ApiError(500, 'INTERNAL', 'x'))).toBe(false)
    expect(shouldRetry(0, new ApiError(404, 'NOT_FOUND', 'x'))).toBe(false)
    expect(shouldRetry(0, new ApiError(0, 'NETWORK', 'x'))).toBe(true)
    expect(shouldRetry(0, new ApiError(0, 'TIMEOUT', 'x'))).toBe(false)
  })

  it('invalidateAll marks tasks, counts, projects and labels stale and leaves the rest', async () => {
    const client = new QueryClient()
    const seeded = {
      list: queryKeys.tasks.list({ view: 'inbox' }),
      counts: queryKeys.tasks.counts,
      projects: queryKeys.projects.all,
      labels: queryKeys.labels.all,
      me: queryKeys.me,
    }
    for (const key of Object.values(seeded)) client.setQueryData(key, 1)

    await invalidateAll(client)

    for (const name of ['list', 'counts', 'projects', 'labels'] as const) {
      expect(client.getQueryState(seeded[name])?.isInvalidated, name).toBe(true)
    }
    expect(client.getQueryState(seeded.me)?.isInvalidated).toBe(false)
  })
})

describe('highlight store', () => {
  beforeEach(() => vi.useFakeTimers())

  it('holds a task id for two seconds and then clears it', () => {
    const store = createHighlightStore()
    const seen: (string | null)[] = []
    store.subscribe(() => seen.push(store.get()))

    store.highlight('t1')
    expect(store.get()).toBe('t1')
    vi.advanceTimersByTime(HIGHLIGHT_MS - 1)
    expect(store.get()).toBe('t1')
    vi.advanceTimersByTime(1)
    expect(store.get()).toBeNull()
    expect(seen).toEqual(['t1', null])
  })

  it('restarts the two seconds when another task is highlighted', () => {
    const store = createHighlightStore()
    store.highlight('t1')
    vi.advanceTimersByTime(1500)
    store.highlight('t2')
    vi.advanceTimersByTime(1500)
    expect(store.get()).toBe('t2')
    vi.advanceTimersByTime(500)
    expect(store.get()).toBeNull()
  })

  it('can be cleared early', () => {
    const store = createHighlightStore()
    store.highlight('t1')
    store.clear()
    expect(store.get()).toBeNull()
  })
})

describe('dialog bus', () => {
  it('opens one request at a time and closes it', () => {
    const bus = createDialogBus()
    const heard = vi.fn()
    bus.subscribe(heard)

    bus.open({ kind: 'task', mode: 'create', projectId: 'p1' })
    expect(bus.get()).toEqual({ kind: 'task', mode: 'create', projectId: 'p1' })
    bus.open({ kind: 'project', mode: 'rename', projectId: 'p2' })
    expect(bus.get()).toEqual({ kind: 'project', mode: 'rename', projectId: 'p2' })
    bus.close()
    expect(bus.get()).toBeNull()
    expect(heard).toHaveBeenCalledTimes(3)
  })

  it('shows a dialog component only the requests of its kind', () => {
    function ConfirmHost() {
      const request = useDialogRequestOf('confirm')
      return <p>{request ? request.title : 'none'}</p>
    }
    render(<ConfirmHost />)
    expect(screen.getByText('none')).toBeInTheDocument()

    act(() => dialogBus.open({ kind: 'task', mode: 'edit', taskId: 't1' }))
    expect(screen.getByText('none')).toBeInTheDocument()

    act(() =>
      dialogBus.open({
        kind: 'confirm',
        title: 'Delete it?',
        confirmLabel: 'Delete',
        onConfirm: () => {},
      }),
    )
    expect(screen.getByText('Delete it?')).toBeInTheDocument()
    act(() => dialogBus.close())
    expect(screen.getByText('none')).toBeInTheDocument()
  })
})

describe('reduced motion', () => {
  it('scrolls smoothly unless the device asks for less motion', () => {
    stubMatchMedia({ reducedMotion: false })
    expect(scrollBehavior()).toBe('smooth')
    stubMatchMedia({ reducedMotion: true })
    expect(scrollBehavior()).toBe('auto')
  })

  it('has a style rule that stops animation, transition and gliding when asked', () => {
    const css = readFileSync(stylesheet, 'utf8')
    const block = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(css)?.[1]
    expect(block).toBeDefined()
    expect(block).toMatch(/animation-duration:\s*0\.01ms/)
    expect(block).toMatch(/transition-duration:\s*0\.01ms/)
    expect(block).toMatch(/scroll-behavior:\s*auto/)
  })

  it('draws one focus ring for every focusable element', () => {
    const css = readFileSync(stylesheet, 'utf8')
    expect(css).toMatch(/:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\)/)
  })
})
