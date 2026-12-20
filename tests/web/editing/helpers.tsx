import { act, fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, vi } from 'vitest'
import type { Subtask } from '../../../src/shared/subtasks.ts'
import type { Task } from '../../../src/shared/tasks.ts'
import * as editing from '../../../src/web/features/editing/index.ts'
import { ApiError } from '../../../src/web/lib/api.ts'
import { dialogBus } from '../../../src/web/lib/dialog-bus.ts'
import type { DialogRequest } from '../../../src/web/lib/dialog-bus.ts'
import { queryKeys } from '../../../src/web/lib/query.ts'
import {
  fakeFetch,
  freshQueryClient,
  renderApp,
  signedIn,
  stubBrowserApis,
  stubMatchMedia,
} from '../foundation/helpers.tsx'

type Handlers = Parameters<typeof fakeFetch>[0]

// Typing through a whole dialog takes seconds on a busy machine. A test cut off at the usual five
// goes on typing into the next test's dialog, which then fails as well.
vi.setConfig({ testTimeout: 60_000 })

export function setUpBrowser(): void {
  beforeEach(() => {
    stubMatchMedia({ width: 1280 })
    stubBrowserApis()
  })
  afterEach(() => {
    act(() => dialogBus.close())
    // The toast store outlives a render: empty it so no message reaches the next test.
    screen.queryAllByRole('button', { name: 'Dismiss', hidden: true }).forEach((button) => {
      fireEvent.click(button)
    })
    vi.unstubAllGlobals()
  })
}

export const projects = [
  { id: 'inbox', name: 'Inbox', isInbox: true, createdAt: 'x', openCount: 1 },
  { id: 'home', name: 'Home', isInbox: false, createdAt: 'x', openCount: 2 },
]

export const labels = ['errand', 'bills', 'Work', 'phone', 'car', 'garden'].map((name, i) => ({
  id: `l${i}`,
  name,
  createdAt: 'x',
  openCount: 0,
}))

export const task: Task = {
  id: 't1',
  projectId: 'inbox',
  projectName: 'Inbox',
  title: 'Pay rent',
  notes: 'Before noon',
  dueDate: '2026-03-05',
  priority: 'high',
  status: 'open',
  completedAt: null,
  createdAt: 'x',
  updatedAt: 'x',
  labels: ['bills'],
  recurrence: null,
  subtaskCount: 0,
  doneSubtaskCount: 0,
}

export const failure = (status: number, code: string, message: string, fields?: object) => () =>
  Response.json({ error: { code, message, ...(fields ? { fields } : {}) } }, { status })

/** The client's own deadline error, thrown before any answer arrives. */
export const timeout = () => () => {
  throw new ApiError(0, 'TIMEOUT', 'The request took too long. Try again.')
}

export const subtask = (over: Partial<Subtask> = {}): Subtask => ({
  id: 's1',
  title: 'Buy stamps',
  done: false,
  position: 1,
  ...over,
})

export const noContent = () => new Response(null, { status: 204 })

export const gone = failure(404, 'NOT_FOUND', 'That task was not found.')

/** An answer the test gives when it chooses, to look at the dialog while the request is out. */
export function held() {
  let resolve: (response: Response) => void = () => {}
  const promise = new Promise<Response>((done) => (resolve = done))
  return {
    handler: () => promise as unknown as Response,
    answer: (response: Response) => resolve(response),
  }
}

/**
 * The app with only the editing feature, a signed-in person and a button to open dialogs from.
 * `invalidated` tells whether the lists were told to ask again.
 */
export function setUp(handlers: Handlers = {}, path = '/') {
  const fetch = fakeFetch({
    'GET /api/me': signedIn(),
    'GET /api/projects': () => Response.json(projects),
    'GET /api/labels': () => Response.json(labels),
    'GET /api/tasks/t1': () => Response.json(task),
    'GET /api/tasks/t1/subtasks': () => Response.json([]),
    ...handlers,
  })
  const queryClient = freshQueryClient()
  const listKey = queryKeys.tasks.list({ view: 'inbox' })
  queryClient.setQueryData(listKey, [])

  const { router } = renderApp({
    path,
    fetch,
    queryClient,
    features: {
      './features/editing/index.ts': editing,
      './features/page/index.ts': {
        routes: [
          { path: '/', element: <button type="button">Opener</button> },
          // The pages the list feature has, by the addresses it gives them.
          { path: '/inbox', element: <button type="button">Opener</button> },
          { path: '/projects/:projectId', element: <button type="button">Opener</button> },
          // Where a lost session leads, so that the signed-in page really goes away.
          { path: '/sign-in', element: <p>Sign in</p>, public: true },
        ],
        sidebar: () => <button type="button">From the sidebar</button>,
      },
    },
  })

  const user = userEvent.setup()
  return {
    user,
    fetch,
    router,
    invalidated: () => queryClient.getQueryState(listKey)?.isInvalidated === true,
    sent: (method: string) => fetch.calls.filter((call) => call.method === method),
    /** Focuses the page's button, as a person would before the dialog is asked for. */
    async open(request: DialogRequest) {
      const opener = await screen.findByRole('button', { name: 'Opener' })
      opener.focus()
      act(() => dialogBus.open(request))
      return screen.findByRole('dialog')
    },
  }
}
