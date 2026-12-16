import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays, localDate } from '../../../src/shared/dates.ts'
import type { Task } from '../../../src/shared/tasks.ts'
import { stubBrowserApis, stubMatchMedia } from '../foundation/helpers.tsx'
import { makeTask } from './fixtures.ts'
import { deferred, failure, renderTasks, server } from './helpers.tsx'

const today = localDate()
const main = () => within(screen.getByRole('main'))
const box = (title: string) => main().findByRole('checkbox', { name: `Complete ${title}` })

beforeEach(() => {
  stubMatchMedia()
  stubBrowserApis()
})
afterEach(() => vi.unstubAllGlobals())

/** A list the fake server changes as it is told. */
function store(...initial: Task[]) {
  let tasks = initial
  return {
    open: () => tasks.filter((task) => task.status === 'open'),
    change: (id: string, change: Partial<Task>) => {
      tasks = tasks.map((task) => (task.id === id ? { ...task, ...change } : task))
      return Response.json(tasks.find((task) => task.id === id))
    },
  }
}

const two = () => store(makeTask({ id: 'a', title: 'A' }), makeTask({ id: 'b', title: 'B' }))

describe('a failed save while the list is being read', () => {
  it('still reads the list again, so an earlier completion leaves it', async () => {
    const user = userEvent.setup()
    const tasks = two()
    let hold = false
    const fetch = server(tasks.open, {
      'GET /api/tasks': () =>
        hold ? (new Promise<Response>(() => {}) as never) : Response.json(tasks.open()),
      'POST /api/tasks/a/complete': () => {
        hold = true
        return tasks.change('a', { status: 'done' })
      },
      'POST /api/tasks/b/complete': () => {
        hold = false
        return failure(500, 'INTERNAL', 'Something broke.')
      },
    })
    await renderTasks(fetch)
    await user.click(await box('A'))
    await waitFor(() => expect(hold).toBe(true))
    await user.click(await box('B'))
    await waitFor(() => expect(main().queryByRole('checkbox', { name: /A$/ })).toBeNull())
    expect(await box('B')).not.toBeChecked()
  })
})

describe('a field left as it was opened', () => {
  it('does not overwrite a value changed elsewhere meanwhile', async () => {
    const user = userEvent.setup()
    const tasks = store(makeTask())
    const fetch = server(tasks.open)
    const { queryClient } = await renderTasks(fetch)
    await user.click(await main().findByRole('button', { name: 'Edit title: Pay rent' }))
    tasks.change('t1', { title: 'Pay rent and water' })
    await act(() => queryClient.invalidateQueries({ queryKey: ['tasks'] }))
    await user.tab()
    expect(
      await main().findByRole('button', { name: 'Edit title: Pay rent and water' }),
    ).toBeInTheDocument()
    expect(fetch.calls.some((call) => call.method === 'PATCH')).toBe(false)
  })
})

describe('keyboard focus after a change', () => {
  it('stays on the checkbox while it saves, and ignores a second press', async () => {
    const user = userEvent.setup()
    const answer = deferred()
    const fetch = server(two().open, { 'POST /api/tasks/a/complete': answer.handler })
    await renderTasks(fetch)
    const checkbox = await box('A')
    checkbox.focus()
    await user.keyboard(' ')
    expect(checkbox).toBeEnabled()
    expect(checkbox).toHaveAttribute('aria-disabled', 'true')
    expect(checkbox).toHaveFocus()
    await user.keyboard(' ')
    expect(fetch.calls.filter((call) => call.method === 'POST')).toHaveLength(1)
    await act(async () => answer.resolve(failure(500, 'INTERNAL', 'Something broke.')))
    expect(checkbox).toHaveFocus()
  })

  it('leaves the priority picker usable while it saves, and ignores a second choice', async () => {
    const user = userEvent.setup()
    const answer = deferred()
    const fetch = server(two().open, { 'PATCH /api/tasks/a': answer.handler })
    await renderTasks(fetch)
    const picker = await main().findByRole('combobox', { name: 'Priority of A' })
    const marked = () => picker.closest('[aria-disabled="true"]')
    expect(marked()).toBeNull()
    await user.click(picker)
    await user.click(await screen.findByRole('option', { name: 'Urgent' }))
    // Says a second choice will not be taken, and looks it.
    expect(marked()).toHaveClass('aria-disabled:opacity-50')
    expect(picker).toHaveFocus()
    await user.click(picker)
    await user.click(await screen.findByRole('option', { name: 'Low' }))
    expect(picker).toBeEnabled()
    expect(fetch.calls.filter((call) => call.method === 'PATCH')).toHaveLength(1)
    await act(async () => answer.resolve(Response.json(makeTask({ id: 'a', title: 'A' }))))
    await waitFor(() => expect(marked()).toBeNull())
  })

  it('goes to the next row, then the heading, as completed rows leave', async () => {
    const user = userEvent.setup()
    const tasks = two()
    await renderTasks(
      server(tasks.open, {
        'POST /api/tasks/a/complete': () => tasks.change('a', { status: 'done' }),
        'POST /api/tasks/b/complete': () => tasks.change('b', { status: 'done' }),
      }),
    )
    ;(await box('A')).focus()
    await user.keyboard(' ')
    await waitFor(async () => expect(await box('B')).toHaveFocus())
    await user.keyboard(' ')
    await waitFor(() =>
      expect(main().getByRole('heading', { level: 1, name: 'Inbox' })).toHaveFocus(),
    )
  })

  it('follows a row that a new due date moves to another group', async () => {
    const user = userEvent.setup()
    const tasks = store(makeTask())
    await renderTasks(
      server(tasks.open, {
        'PATCH /api/tasks/t1': ({ body }) => tasks.change('t1', body as Partial<Task>),
      }),
    )
    await user.click(await main().findByRole('button', { name: /^Due date of Pay rent/ }))
    const input = main().getByLabelText('Due date of Pay rent', { selector: 'input' })
    await user.type(input, addDays(today, 1))
    await user.keyboard('{Enter}')
    expect(await main().findByRole('heading', { level: 2, name: 'This week' })).toBeInTheDocument()
    await waitFor(() =>
      expect(main().getByRole('button', { name: /^Due date of Pay rent/ })).toHaveFocus(),
    )
  })

  it('is not pulled back to a row the person has left', async () => {
    const user = userEvent.setup()
    const tasks = two()
    const { queryClient } = await renderTasks(server(tasks.open))
    ;(await box('A')).focus()
    await user.click(document.body)
    expect(document.body).toHaveFocus()
    tasks.change('a', { status: 'done' })
    await act(() => queryClient.invalidateQueries({ queryKey: ['tasks'] }))
    await waitFor(() => expect(main().queryByRole('checkbox', { name: /A$/ })).toBeNull())
    expect(document.body).toHaveFocus()
  })
})
