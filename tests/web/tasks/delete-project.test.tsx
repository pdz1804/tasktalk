import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as editingFeature from '../../../src/web/features/editing/index.ts'
import * as tasksFeature from '../../../src/web/features/tasks/index.ts'
import { dialogBus } from '../../../src/web/lib/dialog-bus.ts'
import { renderApp, stubBrowserApis, stubMatchMedia } from '../foundation/helpers.tsx'
import { makeTask, projects } from './fixtures.ts'
import { failure, server } from './helpers.tsx'

// The first test of the file waits for the screens to be loaded, which takes seconds on a busy
// machine.
vi.setConfig({ testTimeout: 30_000 })
const slow = { timeout: 10_000 }

beforeEach(() => {
  stubMatchMedia({ width: 1280 })
  stubBrowserApis()
})
afterEach(() => {
  dialogBus.close()
  vi.unstubAllGlobals()
})

/** Both features together, on a server where the project Home can be deleted. */
async function onProjectPage() {
  let deleted = false
  /** The task lists asked for after the delete, each by its project or its view. */
  const asked: string[] = []
  const fetch = server(() => [], {
    'GET /api/projects': () => Response.json(deleted ? [projects[0]] : projects),
    'GET /api/tasks': ({ url }) => {
      const project = url.searchParams.get('projectId')
      if (deleted) asked.push(project ?? url.searchParams.get('view') ?? '')
      if (project !== 'p1') return Response.json([])
      return deleted
        ? failure(404, 'NOT_FOUND', 'No such project.')
        : Response.json([makeTask({ projectId: 'p1', projectName: 'Home' })])
    },
    'DELETE /api/projects/p1': () => {
      deleted = true
      return new Response(null, { status: 204 })
    },
  })
  const app = renderApp({
    features: {
      './features/editing/index.ts': editingFeature,
      './features/tasks/index.ts': tasksFeature,
    },
    fetch,
    path: '/projects/p1',
  })
  await screen.findByRole('heading', { level: 1, name: 'Home' }, slow)
  await screen.findByRole('button', { name: 'Edit title: Pay rent' }, slow)
  return { ...app, asked }
}

async function deleteHome() {
  const user = userEvent.setup()
  const views = within(screen.getByRole('navigation', { name: 'Views' }))
  await user.click(await views.findByRole('button', { name: 'Actions for project Home' }))
  await user.click(await screen.findByRole('menuitem', { name: 'Delete' }))
  await user.click(await screen.findByRole('button', { name: 'Delete project' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
}

describe('deleting the project on screen', () => {
  it('asks nothing more about that project', async () => {
    const { asked, router } = await onProjectPage()
    await deleteHome()
    await screen.findByRole('heading', { level: 1, name: 'Inbox' })
    expect(router.state.location.pathname).toBe('/inbox')
    await waitFor(() => expect(asked).toContain('inbox'))

    // The Inbox may be asked twice: the refresh after the delete can catch its first request.
    expect([...new Set(asked)]).toEqual(['inbox'])
  })

  it('moves focus to the Inbox heading', async () => {
    await onProjectPage()
    await deleteHome()
    const heading = await screen.findByRole('heading', { level: 1, name: 'Inbox' })
    await waitFor(() => expect(heading).toHaveFocus())
  })
})
