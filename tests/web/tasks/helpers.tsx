import { screen } from '@testing-library/react'
import type { Task } from '../../../src/shared/tasks.ts'
import * as tasksFeature from '../../../src/web/features/tasks/index.ts'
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
    'GET /api/tasks/counts': () => Response.json({ inbox: 2, today: 1, upcoming: 4 }),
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
  // The screens are loaded when first needed, which can take more than a second on a busy machine.
  await screen.findByRole('main', undefined, { timeout: 4_000 })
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
