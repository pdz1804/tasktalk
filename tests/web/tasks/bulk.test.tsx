import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays, localDate } from '../../../src/shared/dates.ts'
import type { Task } from '../../../src/shared/tasks.ts'
import { stubBrowserApis, stubMatchMedia } from '../foundation/helpers.tsx'
import { makeTask } from './fixtures.ts'
import { failure, renderTasks, server } from './helpers.tsx'

const today = localDate()
const main = () => within(screen.getByRole('main'))
const toolbar = () => main().getByRole('toolbar', { name: 'Bulk actions' })
const selectedCount = () => within(toolbar()).getByText(/^\d+ selected$/)
const slow = { timeout: 10_000 }

vi.setConfig({ testTimeout: 90_000 })

beforeEach(() => {
  stubMatchMedia({ width: 1280 })
  stubBrowserApis()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function bulkServer(tasks: Task[], extra = {}) {
  return server(() => tasks, {
    'POST /api/tasks/bulk': () => new Response(null, { status: 204 }),
    ...extra,
  })
}

const bulkCalls = (fetch: ReturnType<typeof bulkServer>) =>
  fetch.calls.filter((call) => call.method === 'POST' && call.path === '/api/tasks/bulk')
const lastBulk = (fetch: ReturnType<typeof bulkServer>) => bulkCalls(fetch).at(-1)?.body

const four = [
  makeTask({ id: 'a', title: 'Alpha', dueDate: addDays(today, -1) }),
  makeTask({ id: 'b', title: 'Beta', dueDate: today }),
  makeTask({ id: 'c', title: 'Gamma' }),
  makeTask({ id: 'd', title: 'Delta' }),
]

async function enterBulk() {
  const user = userEvent.setup()
  await user.click(main().getByRole('button', { name: 'Select' }))
  return user
}

async function selectAll(user: ReturnType<typeof userEvent.setup>) {
  await user.click(within(toolbar()).getByRole('button', { name: 'Select all' }))
  await waitFor(() => expect(selectedCount()).toBeInTheDocument())
}

describe('selecting tasks in bulk mode', () => {
  it('selects a shift-click range in the order the list shows, across groups', async () => {
    const fetch = bulkServer(four)
    await renderTasks(fetch)
    await main().findByRole('button', { name: 'Edit title: Alpha' }, slow)
    const user = await enterBulk()
    await main().findByRole('checkbox', { name: 'Select Alpha' })

    await user.click(main().getByRole('checkbox', { name: 'Select Alpha' }))
    await user.keyboard('{Shift>}')
    await user.click(main().getByRole('checkbox', { name: 'Select Delta' }))
    await user.keyboard('{/Shift}')

    expect(selectedCount()).toHaveTextContent('3 selected')
    expect(main().getByRole('checkbox', { name: 'Select Alpha' })).toBeChecked()
    expect(main().getByRole('checkbox', { name: 'Select Beta' })).toBeChecked()
    expect(main().getByRole('checkbox', { name: 'Select Delta' })).toBeChecked()
    expect(main().getByRole('checkbox', { name: 'Select Gamma' })).not.toBeChecked()

    await user.click(within(toolbar()).getByRole('button', { name: 'Complete' }))
    await waitFor(() =>
      expect(lastBulk(fetch)).toEqual({ action: 'complete', taskIds: ['a', 'b', 'd'] }),
    )
  })

  it('selects all with Ctrl+A in the list but not while typing in a field', async () => {
    const fetch = bulkServer(four)
    await renderTasks(fetch)
    await main().findByRole('button', { name: 'Edit title: Alpha' }, slow)
    const user = await enterBulk()

    const search = main().getByRole('searchbox', { name: 'Search tasks' })
    await user.click(search)
    await user.keyboard('{Control>}a{/Control}')
    expect(selectedCount()).toHaveTextContent('0 selected')

    await user.click(main().getByRole('checkbox', { name: 'Select Alpha' }))
    expect(selectedCount()).toHaveTextContent('1 selected')
    await user.keyboard('{Control>}a{/Control}')
    expect(selectedCount()).toHaveTextContent('4 selected')
    expect(main().getByRole('checkbox', { name: 'Select Delta' })).toBeChecked()
  })

  it('caps a selection at one hundred tasks', async () => {
    const many = Array.from({ length: 101 }, (_, index) =>
      makeTask({
        id: `t${index}`,
        title: `Task ${String(index).padStart(3, '0')}`,
      }),
    )
    const fetch = bulkServer(many)
    await renderTasks(fetch)
    await main().findByRole('button', { name: 'Edit title: Task 000' }, slow)
    const user = await enterBulk()
    await selectAll(user)
    expect(selectedCount()).toHaveTextContent('100 selected')

    await user.click(within(toolbar()).getByRole('button', { name: 'Complete' }))
    await waitFor(() => {
      const body = lastBulk(fetch) as { taskIds: string[] }
      expect(body.taskIds).toHaveLength(100)
      expect(body.taskIds[0]).toBe('t0')
      expect(body.taskIds.at(-1)).toBe('t99')
    })
  })
})

describe('bulk actions', () => {
  it('sends each action through the bulk route and clears the selection', async () => {
    const user = userEvent.setup()
    const two = four.slice(0, 2)
    const fetch = bulkServer(two)
    await renderTasks(fetch)
    await main().findByRole('button', { name: 'Edit title: Alpha' }, slow)
    await user.click(main().getByRole('button', { name: 'Select' }))

    const run = async (act: () => Promise<void>, expected: object) => {
      await user.click(within(toolbar()).getByRole('button', { name: 'Select all' }))
      await waitFor(() => expect(selectedCount()).toHaveTextContent('2 selected'))
      await act()
      await waitFor(() => expect(lastBulk(fetch)).toEqual(expected))
      await waitFor(() => expect(selectedCount()).toHaveTextContent('0 selected'))
    }

    await run(() => user.click(within(toolbar()).getByRole('button', { name: 'Complete' })), {
      action: 'complete',
      taskIds: ['a', 'b'],
    })
    await run(() => user.click(within(toolbar()).getByRole('button', { name: 'Reopen' })), {
      action: 'reopen',
      taskIds: ['a', 'b'],
    })
    await run(
      async () => {
        await user.click(within(toolbar()).getByRole('combobox', { name: 'Move selected to' }))
        await user.click(await screen.findByRole('option', { name: 'Home' }))
      },
      { action: 'move', taskIds: ['a', 'b'], projectId: 'p1' },
    )
    await run(
      async () => {
        await user.click(
          within(toolbar()).getByRole('combobox', { name: 'Set priority for selected' }),
        )
        await user.click(await screen.findByRole('option', { name: 'Urgent' }))
      },
      { action: 'setPriority', taskIds: ['a', 'b'], priority: 'urgent' },
    )
    const due = addDays(today, 3)
    await run(
      async () => {
        fireEvent.change(within(toolbar()).getByLabelText('Bulk due date', { selector: 'input' }), {
          target: { value: due },
        })
        await user.click(within(toolbar()).getByRole('button', { name: 'Set due date' }))
      },
      { action: 'setDueDate', taskIds: ['a', 'b'], dueDate: due },
    )
    await run(() => user.click(within(toolbar()).getByRole('button', { name: 'Clear due date' })), {
      action: 'setDueDate',
      taskIds: ['a', 'b'],
      dueDate: null,
    })
    await user.click(within(toolbar()).getByRole('button', { name: 'Select all' }))
    await waitFor(() => expect(selectedCount()).toHaveTextContent('2 selected'))
    await user.click(within(toolbar()).getByRole('button', { name: 'Delete' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'Delete 2 tasks?' })).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(lastBulk(fetch)).toEqual({ action: 'delete', taskIds: ['a', 'b'] }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('confirms the delete count and returns focus to the delete button on cancel', async () => {
    const user = userEvent.setup()
    const fetch = bulkServer(four.slice(0, 2))
    await renderTasks(fetch)
    await main().findByRole('button', { name: 'Edit title: Alpha' }, slow)
    await enterBulk()

    await user.click(main().getByRole('checkbox', { name: 'Select Alpha' }))
    await user.click(within(toolbar()).getByRole('button', { name: 'Delete' }))
    let dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'Delete 1 task?' })).toBeInTheDocument()
    expect(
      within(dialog).getByText('They will be removed for good. This cannot be undone.'),
    ).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() =>
      expect(within(toolbar()).getByRole('button', { name: 'Delete' })).toHaveFocus(),
    )

    await user.click(within(toolbar()).getByRole('button', { name: 'Select all' }))
    await user.click(within(toolbar()).getByRole('button', { name: 'Delete' }))
    dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'Delete 2 tasks?' })).toBeInTheDocument()
    expect(bulkCalls(fetch)).toHaveLength(0)
  })

  it('reports a missing task and reads the list again', async () => {
    const user = userEvent.setup()
    let listed = 0
    const fetch = server(() => [makeTask({ id: 'a', title: 'Alpha' })], {
      'GET /api/tasks': () => {
        listed += 1
        return Response.json([makeTask({ id: 'a', title: 'Alpha' })])
      },
      'POST /api/tasks/bulk': () => failure(404, 'NOT_FOUND', 'No such task.'),
    })
    await renderTasks(fetch)
    await main().findByRole('button', { name: 'Edit title: Alpha' }, slow)
    const before = listed
    await enterBulk()
    await user.click(main().getByRole('checkbox', { name: 'Select Alpha' }))
    await user.click(within(toolbar()).getByRole('button', { name: 'Complete' }))

    expect(await screen.findByText('Task not found')).toBeInTheDocument()
    expect(screen.getByText('The list has been refreshed.')).toBeInTheDocument()
    await waitFor(() => expect(listed).toBeGreaterThan(before))
  })
})
