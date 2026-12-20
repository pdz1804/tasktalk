import { screen, within } from '@testing-library/react'
import type { Task } from '../../../src/shared/tasks.ts'
import * as tasksFeature from '../../../src/web/features/tasks/index.ts'
import { ApiError } from '../../../src/web/lib/api.ts'
import { fakeFetch, renderApp, signedIn } from '../foundation/helpers.tsx'
import { labels, projects } from './fixtures.ts'

export type Handlers = Parameters<typeof fakeFetch>[0]

export const failure = (status: number, code: string, message: string) =>
  Response.json({ error: { code, message } }, { status })

/** A server that knows the person, the sidebar and a list; a test overrides what it cares about. */
export function server(tasks: () => Task[], extra: Handlers = {}) {
  const queries: URLSearchParams[] = []
  const fetch = fakeFetch({
    'GET /api/me': signedIn(),
    'GET /api/projects': () => Response.json(projects),
    'GET /api/labels': () => Response.json(labels),
    'GET /api/tasks/counts': () => Response.json({ inbox: 2, today: 1, upcoming: 4, doneToday: 0 }),
    'GET /api/tasks': ({ url }) => {
      queries.push(url.searchParams)
      return Response.json(tasks())
    },
    ...extra,
  })
  return Object.assign(fetch, { queries })
}

/** Renders the app and waits until the person is known and the page is there. */
export async function renderTasks(fetch: typeof globalThis.fetch, path = '/inbox') {
  const app = renderApp({ features: { './features/tasks/index.ts': tasksFeature }, fetch, path })
  await screen.findByRole('main', {}, { timeout: 10_000 })
  // The shell renders before the task screen's part has loaded; the heading says it is there.
  await within(screen.getByRole('main')).findByRole('heading', { level: 1 }, { timeout: 10_000 })
  return app
}

/** A response the test sends when it chooses. */
export function deferred() {
  let resolve: (response: Response) => void = () => {}
  const promise = new Promise<Response>((done) => {
    resolve = done
  })
  return { handler: () => promise as never, resolve }
}

/**
 * Rejects the first matching request with the error the client raises when its deadline passes,
 * and counts every attempt so a test can see that nothing was sent again by itself.
 */
export function timeoutFirst(
  fetch: typeof globalThis.fetch,
  method: string,
  path: string,
  onTimeout?: () => void,
) {
  let attempts = 0
  let timed = false
  const wrapped: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(String(input), 'http://localhost')
    if ((init?.method ?? 'GET').toUpperCase() === method && url.pathname === path) {
      attempts += 1
      if (!timed) {
        timed = true
        onTimeout?.()
        throw new ApiError(0, 'TIMEOUT', 'The request took too long. Try again.')
      }
    }
    return fetch(input, init)
  }
  return { fetch: wrapped, attempts: () => attempts }
}
