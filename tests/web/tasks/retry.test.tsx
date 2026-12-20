import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays, localDate } from '../../../src/shared/dates.ts'
import type { Task } from '../../../src/shared/tasks.ts'
import { InlineField } from '../../../src/web/features/tasks/inline-field.tsx'
import {
  CHECK_FAILED,
  NOT_APPLIED,
  TIMEOUT_UNKNOWN,
} from '../../../src/web/features/tasks/recovery.tsx'
import { freshQueryClient, stubBrowserApis, stubMatchMedia } from '../foundation/helpers.tsx'
import { makeTask } from './fixtures.ts'
import { failure, renderTasks, server, timeoutFirst } from './helpers.tsx'

const today = localDate()
const main = () => within(screen.getByRole('main'))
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

describe('a quick add that times out', () => {
  it('keeps what was typed and only sends it again when asked', async () => {
    const user = userEvent.setup()
    const due = addDays(today, 2)
    const base = server(() => [], {
      'POST /api/tasks': ({ body }) =>
        Response.json(makeTask({ id: 'new', title: (body as { title: string }).title }), {
          status: 201,
        }),
    })
    const timed = timeoutFirst(base, 'POST', '/api/tasks')
    await renderTasks(timed.fetch)
    await screen.findByRole('link', { name: 'Home, 3 open' })

    const title = main().getByRole('textbox', { name: 'Quick add title' })
    const dueInput = main().getByLabelText('Quick add due date', { selector: 'input' })
    const priority = main().getByRole('combobox', { name: 'Quick add priority' })
    await user.type(title, 'Buy milk')
    fireEvent.change(dueInput, { target: { value: due } })
    await user.click(priority)
    await user.click(await screen.findByRole('option', { name: 'Urgent' }))
    await user.click(main().getByRole('button', { name: 'Quick add' }))

    expect(await main().findByText(TIMEOUT_UNKNOWN)).toBeInTheDocument()
    expect(title).toHaveValue('Buy milk')
    expect(dueInput).toHaveValue(due)
    expect(priority).toHaveTextContent('Urgent')
    expect(title).toBeDisabled()
    expect(timed.attempts()).toBe(1)
    expect(base.calls.filter((call) => call.method === 'POST')).toHaveLength(0)

    await user.click(main().getByRole('button', { name: 'Try again' }))
    expect(await main().findByText(NOT_APPLIED)).toBeInTheDocument()
    expect(timed.attempts()).toBe(1)
    expect(
      base.queries.some((query) => query.get('q') === 'Buy milk' && query.get('status') === 'all'),
    ).toBe(true)

    await user.click(main().getByRole('button', { name: 'Resubmit' }))
    expect(await main().findByText('The task was added.')).toBeInTheDocument()
    expect(timed.attempts()).toBe(2)
    expect(base.calls.find((call) => call.method === 'POST')?.body).toEqual({
      title: 'Buy milk',
      dueDate: due,
      priority: 'urgent',
      projectId: 'inbox-id',
    })
    await waitFor(() => expect(title).toBeEnabled())
    expect(title).toHaveValue('')
    expect(dueInput).toHaveValue('')
    expect(priority).toHaveTextContent('Medium')
  })

  it('accepts the task when checking finds that it was created', async () => {
    const user = userEvent.setup()
    let created = false
    const base = server(() => (created ? [makeTask({ id: 'new', title: 'Buy milk' })] : []))
    const timed = timeoutFirst(base, 'POST', '/api/tasks', () => {
      created = true
    })
    await renderTasks(timed.fetch)
    await screen.findByRole('link', { name: 'Home, 3 open' })
    const title = main().getByRole('textbox', { name: 'Quick add title' })
    await user.type(title, 'Buy milk')
    await user.click(main().getByRole('button', { name: 'Quick add' }))

    expect(await main().findByText(TIMEOUT_UNKNOWN)).toBeInTheDocument()
    expect(timed.attempts()).toBe(1)
    await user.click(main().getByRole('button', { name: 'Try again' }))

    expect(await main().findByText('The task was added.')).toBeInTheDocument()
    expect(timed.attempts()).toBe(1)
    expect(base.calls.filter((call) => call.method === 'POST')).toHaveLength(0)
    expect(title).toHaveValue('')
    expect(title).toBeEnabled()
  })

  it('does not count a task that was already there as the new one', async () => {
    const user = userEvent.setup()
    const existing = makeTask({ id: 'old', title: 'Buy milk' })
    const base = server(() => [existing], {
      'POST /api/tasks': ({ body }) =>
        Response.json(makeTask({ id: 'new', title: (body as { title: string }).title }), {
          status: 201,
        }),
    })
    const timed = timeoutFirst(base, 'POST', '/api/tasks')
    await renderTasks(timed.fetch)
    await screen.findByRole('link', { name: 'Home, 3 open' })
    const title = main().getByRole('textbox', { name: 'Quick add title' })
    await user.type(title, 'Buy milk')
    await user.click(main().getByRole('button', { name: 'Quick add' }))

    expect(await main().findByText(TIMEOUT_UNKNOWN)).toBeInTheDocument()
    await user.click(main().getByRole('button', { name: 'Try again' }))
    expect(await main().findByText(NOT_APPLIED)).toBeInTheDocument()
    expect(timed.attempts()).toBe(1)
  })

  it('offers Dismiss when the check fails, which unlocks quick add and keeps the values', async () => {
    const user = userEvent.setup()
    let failList = false
    const base = server(() => [], {
      'GET /api/tasks': () =>
        failList ? failure(500, 'INTERNAL', 'Something broke.') : Response.json([]),
      'POST /api/tasks': ({ body }) =>
        Response.json(makeTask({ id: 'new', title: (body as { title: string }).title }), {
          status: 201,
        }),
    })
    const timed = timeoutFirst(base, 'POST', '/api/tasks')
    await renderTasks(timed.fetch)
    await screen.findByRole('link', { name: 'Home, 3 open' })
    const title = main().getByRole('textbox', { name: 'Quick add title' })
    await user.type(title, 'Buy milk')
    await user.click(main().getByRole('button', { name: 'Quick add' }))

    expect(await main().findByText(TIMEOUT_UNKNOWN)).toBeInTheDocument()
    expect(main().getByRole('button', { name: 'Dismiss' })).toBeEnabled()
    failList = true
    await user.click(main().getByRole('button', { name: 'Try again' }))
    expect(await main().findByText(CHECK_FAILED)).toBeInTheDocument()
    await user.click(main().getByRole('button', { name: 'Dismiss' }))

    expect(main().queryByText(CHECK_FAILED)).toBeNull()
    expect(title).toBeEnabled()
    expect(title).toHaveValue('Buy milk')
    expect(main().getByRole('button', { name: 'Quick add' })).toBeEnabled()
    expect(timed.attempts()).toBe(1)
  })

  it('refreshes the list when Dismiss closes an unknown outcome whose check failed', async () => {
    const user = userEvent.setup()
    let created = false
    let failList = false
    const base = server(() => (created ? [makeTask({ id: 'new', title: 'Buy milk' })] : []), {
      'GET /api/tasks': () =>
        failList
          ? failure(500, 'INTERNAL', 'Something broke.')
          : Response.json(created ? [makeTask({ id: 'new', title: 'Buy milk' })] : []),
      'POST /api/tasks': ({ body }) =>
        Response.json(makeTask({ id: 'new', title: (body as { title: string }).title }), {
          status: 201,
        }),
    })
    const timed = timeoutFirst(base, 'POST', '/api/tasks', () => {
      created = true
    })
    await renderTasks(timed.fetch)
    await screen.findByRole('link', { name: 'Home, 3 open' })
    const title = main().getByRole('textbox', { name: 'Quick add title' })
    await user.type(title, 'Buy milk')
    await user.click(main().getByRole('button', { name: 'Quick add' }))

    expect(await main().findByText(TIMEOUT_UNKNOWN)).toBeInTheDocument()
    expect(main().queryByRole('button', { name: 'Edit title: Buy milk' })).toBeNull()
    failList = true
    await user.click(main().getByRole('button', { name: 'Try again' }))
    expect(await main().findByText(CHECK_FAILED)).toBeInTheDocument()
    failList = false
    const countsBefore = base.calls.filter((call) => call.path === '/api/tasks/counts').length
    await user.click(main().getByRole('button', { name: 'Dismiss' }))

    expect(await main().findByRole('button', { name: 'Edit title: Buy milk' })).toBeInTheDocument()
    await waitFor(() =>
      expect(base.calls.filter((call) => call.path === '/api/tasks/counts').length).toBeGreaterThan(
        countsBefore,
      ),
    )
    expect(timed.attempts()).toBe(1)
  })
})

describe('an inline edit that times out', () => {
  async function editTitle(
    user: ReturnType<typeof userEvent.setup>,
    timed: ReturnType<typeof timeoutFirst>,
  ) {
    await renderTasks(timed.fetch)
    await user.click(await main().findByRole('button', { name: 'Edit title: Pay rent' }, slow))
    const input = main().getByRole('textbox', { name: 'Title of Pay rent' })
    await user.clear(input)
    await user.type(input, 'New words{Enter}')
    return input
  }

  it('keeps the draft and closes when the server already has it', async () => {
    const user = userEvent.setup()
    let task = makeTask()
    const base = server(() => [task], {
      'GET /api/tasks/t1': () => Response.json(task),
      'PATCH /api/tasks/t1': ({ body }) => {
        task = { ...task, ...(body as Partial<Task>) }
        return Response.json(task)
      },
    })
    const timed = timeoutFirst(base, 'PATCH', '/api/tasks/t1', () => {
      task = { ...task, title: 'New words' }
    })
    const input = await editTitle(user, timed)

    expect(await main().findByText(TIMEOUT_UNKNOWN)).toBeInTheDocument()
    expect(input).toHaveValue('New words')
    expect(input).toHaveAttribute('readonly')
    expect(timed.attempts()).toBe(1)
    expect(base.calls.filter((call) => call.method === 'PATCH')).toHaveLength(0)

    await user.click(main().getByRole('button', { name: 'Try again' }))
    expect(await main().findByRole('button', { name: 'Edit title: New words' })).toBeInTheDocument()
    expect(timed.attempts()).toBe(1)
    expect(base.calls.filter((call) => call.method === 'PATCH')).toHaveLength(0)
  })

  it('offers a manual resubmit when checking finds the old title', async () => {
    const user = userEvent.setup()
    let task = makeTask()
    const base = server(() => [task], {
      'GET /api/tasks/t1': () => Response.json(task),
      'PATCH /api/tasks/t1': ({ body }) => {
        task = { ...task, ...(body as Partial<Task>) }
        return Response.json(task)
      },
    })
    const timed = timeoutFirst(base, 'PATCH', '/api/tasks/t1')
    const input = await editTitle(user, timed)

    expect(await main().findByText(TIMEOUT_UNKNOWN)).toBeInTheDocument()
    await user.click(main().getByRole('button', { name: 'Try again' }))
    expect(await main().findByText(NOT_APPLIED)).toBeInTheDocument()
    expect(input).toHaveValue('New words')
    expect(timed.attempts()).toBe(1)

    await user.click(main().getByRole('button', { name: 'Resubmit' }))
    expect(await main().findByRole('button', { name: 'Edit title: New words' })).toBeInTheDocument()
    expect(timed.attempts()).toBe(2)
    expect(base.calls.filter((call) => call.method === 'PATCH')).toHaveLength(1)
  })

  it('unlocks the field while keeping the draft when Dismiss closes a failed check', async () => {
    const user = userEvent.setup()
    let task = makeTask()
    let failCheck = false
    const base = server(() => [task], {
      'GET /api/tasks/t1': () =>
        failCheck ? failure(500, 'INTERNAL', 'Something broke.') : Response.json(task),
      'PATCH /api/tasks/t1': ({ body }) => {
        task = { ...task, ...(body as Partial<Task>) }
        return Response.json(task)
      },
    })
    const timed = timeoutFirst(base, 'PATCH', '/api/tasks/t1', () => {
      task = { ...task, title: 'New words' }
    })
    const input = await editTitle(user, timed)

    expect(await main().findByText(TIMEOUT_UNKNOWN)).toBeInTheDocument()
    expect(input).toHaveAttribute('readonly')
    failCheck = true
    await user.click(main().getByRole('button', { name: 'Try again' }))
    expect(await main().findByText(CHECK_FAILED)).toBeInTheDocument()
    const listCallsBefore = base.calls.filter(
      (call) => call.method === 'GET' && call.path === '/api/tasks',
    ).length
    const dismiss = main().getByRole('button', { name: 'Dismiss' })
    dismiss.focus()
    expect(dismiss).toHaveFocus()
    await user.click(dismiss)

    expect(main().queryByText(CHECK_FAILED)).toBeNull()
    expect(input).not.toHaveAttribute('readonly')
    expect(input).toHaveValue('New words')
    expect(input).toHaveFocus()
    await waitFor(() =>
      expect(
        base.calls.filter((call) => call.method === 'GET' && call.path === '/api/tasks').length,
      ).toBeGreaterThan(listCallsBefore),
    )
    expect(timed.attempts()).toBe(1)
    expect(base.calls.filter((call) => call.method === 'PATCH')).toHaveLength(0)
  })

  it('puts focus back on the input when Dismiss closes a failed check on its own', async () => {
    const user = userEvent.setup()
    const client = freshQueryClient()
    const save = vi.fn().mockResolvedValue({
      ok: false,
      failure: { message: TIMEOUT_UNKNOWN, timeout: true },
    })
    const recheck = vi.fn().mockRejectedValue(new Error('offline'))
    render(
      <QueryClientProvider client={client}>
        <InlineField
          type="text"
          value="Pay rent"
          label="Title of Pay rent"
          buttonLabel="Edit title: Pay rent"
          check={() => undefined}
          save={save}
          recheck={recheck}
        >
          Pay rent
        </InlineField>
      </QueryClientProvider>,
    )

    await user.click(screen.getByRole('button', { name: 'Edit title: Pay rent' }))
    const input = screen.getByRole('textbox', { name: 'Title of Pay rent' })
    await user.clear(input)
    await user.type(input, 'New words')
    await user.keyboard('{Enter}')
    expect(await screen.findByText(TIMEOUT_UNKNOWN)).toBeInTheDocument()
    expect(save).toHaveBeenCalledWith('New words')

    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText(CHECK_FAILED)).toBeInTheDocument()
    const dismiss = screen.getByRole('button', { name: 'Dismiss' })
    dismiss.focus()
    await user.click(dismiss)

    expect(input).not.toHaveAttribute('readonly')
    expect(input).toHaveValue('New words')
    expect(input).toHaveFocus()
  })
})

describe('a row change that times out', () => {
  it('checks the task before sending the completion again', async () => {
    const user = userEvent.setup()
    let task = makeTask({ id: 'a', title: 'Alpha' })
    const base = server(() => (task.status === 'open' ? [task] : []), {
      'GET /api/tasks/a': () => Response.json(task),
      'POST /api/tasks/a/complete': () => {
        task = { ...task, status: 'done' }
        return Response.json(task)
      },
    })
    const timed = timeoutFirst(base, 'POST', '/api/tasks/a/complete')
    await renderTasks(timed.fetch)
    const row = () => document.querySelector('#main [data-task="a"]') as HTMLElement
    await main().findByRole('button', { name: 'Edit title: Alpha' }, slow)
    await user.click(within(row()).getByRole('checkbox', { name: 'Complete Alpha' }))

    await waitFor(() => expect(within(row()).getByText(TIMEOUT_UNKNOWN)).toBeInTheDocument(), slow)
    expect(timed.attempts()).toBe(1)
    expect(base.calls.filter((call) => call.method === 'POST')).toHaveLength(0)
    expect(within(row()).getByRole('checkbox', { name: 'Complete Alpha' })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    expect(within(row()).getByRole('button', { name: 'Drag Alpha' })).toBeDisabled()

    await user.click(within(row()).getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(within(row()).getByText(NOT_APPLIED)).toBeInTheDocument(), slow)
    expect(timed.attempts()).toBe(1)
    expect(base.calls.filter((call) => call.method === 'POST')).toHaveLength(0)

    await user.click(within(row()).getByRole('button', { name: 'Resubmit' }))
    await waitFor(
      () => expect(main().queryByRole('button', { name: 'Edit title: Alpha' })).toBeNull(),
      slow,
    )
    expect(timed.attempts()).toBe(2)
    expect(base.calls.filter((call) => call.method === 'POST')).toHaveLength(1)
  })

  it('refreshes the list when Dismiss closes an unknown completion', async () => {
    const user = userEvent.setup()
    let task = makeTask({ id: 'a', title: 'Alpha' })
    let listFails = false
    const base = server(() => (task.status === 'open' ? [task] : []), {
      'GET /api/tasks': () =>
        listFails
          ? failure(400, 'VALIDATION_ERROR', 'The list could not be loaded.')
          : Response.json(task.status === 'open' ? [task] : []),
      'POST /api/tasks/a/complete': () => {
        task = { ...task, status: 'done' }
        return Response.json(task)
      },
    })
    const timed = timeoutFirst(base, 'POST', '/api/tasks/a/complete', () => {
      task = { ...task, status: 'done' }
      listFails = true
    })
    await renderTasks(timed.fetch)
    const row = () => document.querySelector('#main [data-task="a"]') as HTMLElement
    await main().findByRole('button', { name: 'Edit title: Alpha' }, slow)
    await user.click(within(row()).getByRole('checkbox', { name: 'Complete Alpha' }))

    await waitFor(() => expect(within(row()).getByText(TIMEOUT_UNKNOWN)).toBeInTheDocument(), slow)
    expect(main().getByRole('button', { name: 'Edit title: Alpha' })).toBeInTheDocument()
    listFails = false
    const countsBefore = base.calls.filter((call) => call.path === '/api/tasks/counts').length
    await user.click(within(row()).getByRole('button', { name: 'Dismiss' }))

    await waitFor(
      () => expect(main().queryByRole('button', { name: 'Edit title: Alpha' })).toBeNull(),
      slow,
    )
    await waitFor(() =>
      expect(base.calls.filter((call) => call.path === '/api/tasks/counts').length).toBeGreaterThan(
        countsBefore,
      ),
    )
    expect(timed.attempts()).toBe(1)
    expect(base.calls.filter((call) => call.method === 'POST')).toHaveLength(0)
  })
})

describe('a bulk change that times out', () => {
  it('keeps the selection and checks the list before sending it again', async () => {
    const user = userEvent.setup()
    const tasks = [makeTask({ id: 'a', title: 'Alpha' }), makeTask({ id: 'b', title: 'Beta' })]
    const base = server(() => tasks, {
      'POST /api/tasks/bulk': () => new Response(null, { status: 204 }),
    })
    const timed = timeoutFirst(base, 'POST', '/api/tasks/bulk')
    await renderTasks(timed.fetch)
    await main().findByRole('button', { name: 'Edit title: Alpha' }, slow)
    const toolbar = () => main().getByRole('toolbar', { name: 'Bulk actions' })
    const selectedCount = () => within(toolbar()).getByText(/^\d+ selected$/)
    await user.click(main().getByRole('button', { name: 'Select' }))
    await user.click(await main().findByRole('checkbox', { name: 'Select Alpha' }))
    await user.click(within(toolbar()).getByRole('button', { name: 'Complete' }))

    expect(await main().findByText(TIMEOUT_UNKNOWN)).toBeInTheDocument()
    expect(selectedCount()).toHaveTextContent('1 selected')
    expect(within(toolbar()).getByRole('button', { name: 'Complete' })).toBeDisabled()
    expect(main().getByRole('checkbox', { name: 'Select Alpha' })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    expect(timed.attempts()).toBe(1)
    expect(base.calls.filter((call) => call.method === 'POST')).toHaveLength(0)

    await user.click(main().getByRole('button', { name: 'Try again' }))
    expect(await main().findByText(NOT_APPLIED)).toBeInTheDocument()
    expect(selectedCount()).toHaveTextContent('1 selected')
    expect(timed.attempts()).toBe(1)
    expect(base.calls.filter((call) => call.method === 'POST')).toHaveLength(0)

    await user.click(main().getByRole('button', { name: 'Resubmit' }))
    await waitFor(() => expect(selectedCount()).toHaveTextContent('0 selected'))
    expect(timed.attempts()).toBe(2)
    expect(base.calls.filter((call) => call.method === 'POST')).toHaveLength(1)
  })

  it('refreshes the list when Dismiss closes an unknown bulk change', async () => {
    const user = userEvent.setup()
    let task = makeTask({ id: 'a', title: 'Alpha' })
    const base = server(() => (task.status === 'open' ? [task] : []), {
      'POST /api/tasks/bulk': () => new Response(null, { status: 204 }),
    })
    const timed = timeoutFirst(base, 'POST', '/api/tasks/bulk', () => {
      task = { ...task, status: 'done' }
    })
    await renderTasks(timed.fetch)
    await main().findByRole('button', { name: 'Edit title: Alpha' }, slow)
    const toolbar = () => main().getByRole('toolbar', { name: 'Bulk actions' })
    await user.click(main().getByRole('button', { name: 'Select' }))
    await user.click(await main().findByRole('checkbox', { name: 'Select Alpha' }))
    await user.click(within(toolbar()).getByRole('button', { name: 'Complete' }))

    expect(await main().findByText(TIMEOUT_UNKNOWN)).toBeInTheDocument()
    expect(main().getByRole('button', { name: 'Edit title: Alpha' })).toBeInTheDocument()
    const countsBefore = base.calls.filter((call) => call.path === '/api/tasks/counts').length
    await user.click(main().getByRole('button', { name: 'Dismiss' }))

    await waitFor(() =>
      expect(main().queryByRole('button', { name: 'Edit title: Alpha' })).toBeNull(),
    )
    await waitFor(() =>
      expect(base.calls.filter((call) => call.path === '/api/tasks/counts').length).toBeGreaterThan(
        countsBefore,
      ),
    )
    expect(timed.attempts()).toBe(1)
    expect(base.calls.filter((call) => call.method === 'POST')).toHaveLength(0)
  })
})
