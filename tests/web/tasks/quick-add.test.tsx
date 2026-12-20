import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays, localDate } from '../../../src/shared/dates.ts'
import { stubBrowserApis, stubMatchMedia } from '../foundation/helpers.tsx'
import { makeTask } from './fixtures.ts'
import { failure, renderTasks, server } from './helpers.tsx'

const today = localDate()
const main = () => within(screen.getByRole('main'))

beforeEach(() => {
  stubMatchMedia({ width: 1280 })
  stubBrowserApis()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function quickAddServer(extra = {}) {
  const fetch = server(() => [], {
    'POST /api/tasks': ({ body }) => {
      const input = body as { title: string }
      return Response.json(makeTask({ id: 'new', title: input.title }), { status: 201 })
    },
    ...extra,
  })
  return fetch
}

const posted = (fetch: ReturnType<typeof quickAddServer>) =>
  fetch.calls.find((call) => call.method === 'POST' && call.path === '/api/tasks')?.body

describe('the quick-add bar', () => {
  it('uses the entered text only as the title and sends the explicit controls', async () => {
    const user = userEvent.setup()
    const fetch = quickAddServer()
    await renderTasks(fetch)
    // The Inbox project is known once the sidebar has its projects.
    await screen.findByRole('link', { name: 'Home, 3 open' })
    const title = main().getByRole('textbox', { name: 'Quick add title' })
    await user.type(title, 'Call mom tomorrow 5pm high priority #home')
    await user.click(main().getByRole('button', { name: 'Quick add' }))

    expect(await main().findByText('The task was added.')).toBeInTheDocument()
    expect(posted(fetch)).toEqual({
      title: 'Call mom tomorrow 5pm high priority #home',
      dueDate: null,
      priority: 'medium',
      projectId: 'inbox-id',
    })
    expect(title).toHaveValue('')
  })

  it('sends a chosen due date, priority and project', async () => {
    const user = userEvent.setup()
    const fetch = quickAddServer()
    await renderTasks(fetch)
    await screen.findByRole('link', { name: 'Home, 3 open' })
    const due = addDays(today, 2)

    await user.type(main().getByRole('textbox', { name: 'Quick add title' }), 'Buy milk')
    fireEvent.change(main().getByLabelText('Quick add due date', { selector: 'input' }), {
      target: { value: due },
    })
    await user.click(main().getByRole('combobox', { name: 'Quick add priority' }))
    await user.click(await screen.findByRole('option', { name: 'Urgent' }))
    await user.click(main().getByRole('combobox', { name: 'Quick add project' }))
    await user.click(await screen.findByRole('option', { name: 'Home' }))
    await user.click(main().getByRole('button', { name: 'Quick add' }))

    await waitFor(() =>
      expect(posted(fetch)).toEqual({
        title: 'Buy milk',
        dueDate: due,
        priority: 'urgent',
        projectId: 'p1',
      }),
    )
    expect(main().getByRole('textbox', { name: 'Quick add title' })).toHaveValue('')
    expect(main().getByLabelText('Quick add due date', { selector: 'input' })).toHaveValue('')
    expect(main().getByRole('combobox', { name: 'Quick add priority' })).toHaveTextContent('Medium')
    expect(main().getByRole('combobox', { name: 'Quick add project' })).toHaveTextContent('Inbox')
  })

  it('starts in the project of a project page', async () => {
    const user = userEvent.setup()
    const fetch = quickAddServer()
    await renderTasks(fetch, '/projects/p1')
    await waitFor(() =>
      expect(main().getByRole('combobox', { name: 'Quick add project' })).toHaveTextContent('Home'),
    )
    const title = main().getByRole('textbox', { name: 'Quick add title' })
    await user.type(title, 'Fix the shelf{Enter}')

    await waitFor(() =>
      expect(posted(fetch)).toEqual({
        title: 'Fix the shelf',
        dueDate: null,
        priority: 'medium',
        projectId: 'p1',
      }),
    )
  })

  it('refuses an empty title without asking the server', async () => {
    const user = userEvent.setup()
    const fetch = quickAddServer()
    await renderTasks(fetch)
    await user.type(main().getByRole('textbox', { name: 'Quick add title' }), '   ')
    await user.click(main().getByRole('button', { name: 'Quick add' }))

    expect(await main().findByRole('alert')).toHaveTextContent('Enter a title.')
    expect(posted(fetch)).toBeUndefined()
  })

  it('keeps what was typed when the server refuses the new task', async () => {
    const user = userEvent.setup()
    const fetch = quickAddServer({
      'POST /api/tasks': () => failure(500, 'INTERNAL', 'Something broke.'),
    })
    await renderTasks(fetch)
    const title = main().getByRole('textbox', { name: 'Quick add title' })
    await user.type(title, 'Buy milk')
    await user.click(main().getByRole('button', { name: 'Quick add' }))

    expect(await main().findByRole('alert')).toHaveTextContent('Something broke.')
    expect(title).toHaveValue('Buy milk')
    expect(title).toBeEnabled()
  })
})
