import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays, localDate } from '../../../src/shared/dates.ts'
import type { Task } from '../../../src/shared/tasks.ts'
import { formatDay } from '../../../src/web/features/tasks/grouping.ts'
import { dialogBus } from '../../../src/web/lib/dialog-bus.ts'
import { highlightStore } from '../../../src/web/lib/highlight.ts'
import { stubBrowserApis, stubMatchMedia } from '../foundation/helpers.tsx'
import { makeTask } from './fixtures.ts'
import { deferred, failure, renderTasks, server } from './helpers.tsx'

const today = localDate()
const main = () => within(screen.getByRole('main'))
const titleButton = (title = 'Pay rent') =>
  main().findByRole('button', { name: `Edit title: ${title}` })

/** A list of one task that the fake server changes as it is told. */
function oneTask(over: Partial<Task> = {}) {
  let task = makeTask(over)
  return {
    list: () => [task],
    save: (change: Partial<Task>) => {
      task = { ...task, ...change }
      return Response.json(task)
    },
  }
}

beforeEach(() => {
  stubMatchMedia()
  stubBrowserApis()
})
afterEach(() => {
  dialogBus.close()
  highlightStore.clear()
  vi.unstubAllGlobals()
})

describe('long names', () => {
  it('lets a project name with no spaces break instead of widening the page', async () => {
    const projectName = 'W'.repeat(60)
    const task = oneTask({ projectName, dueDate: today })
    await renderTasks(server(task.list), '/today')
    expect(await main().findByText(projectName)).toHaveClass('min-w-0', '[overflow-wrap:anywhere]')
  })
})

describe('completing and reopening', () => {
  it('completes, then reopens from the completed list', async () => {
    const user = userEvent.setup()
    const task = oneTask()
    const fetch = server(task.list, {
      'POST /api/tasks/t1/complete': () => task.save({ status: 'done' }),
      'POST /api/tasks/t1/reopen': () => task.save({ status: 'open' }),
    })
    await renderTasks(fetch)
    await user.click(await main().findByRole('checkbox', { name: 'Complete Pay rent' }))
    await waitFor(() =>
      expect(main().getByRole('checkbox', { name: 'Reopen Pay rent' })).toBeEnabled(),
    )
    await user.click(main().getByRole('checkbox', { name: 'Reopen Pay rent' }))
    expect(await main().findByRole('checkbox', { name: 'Complete Pay rent' })).not.toBeChecked()
    expect(fetch.calls.filter((call) => call.method === 'POST').map((call) => call.path)).toEqual([
      '/api/tasks/t1/complete',
      '/api/tasks/t1/reopen',
    ])
  })

  it('checks the box at once and takes it back when the server refuses', async () => {
    const user = userEvent.setup()
    const answer = deferred()
    await renderTasks(server(() => [makeTask()], { 'POST /api/tasks/t1/complete': answer.handler }))
    await user.click(await main().findByRole('checkbox', { name: 'Complete Pay rent' }))
    expect(main().getByRole('checkbox', { name: 'Reopen Pay rent' })).toBeChecked()

    await act(async () => answer.resolve(failure(500, 'INTERNAL', 'Something broke.')))
    expect(await screen.findByText('Could not save')).toBeInTheDocument()
    expect(main().getByRole('checkbox', { name: 'Complete Pay rent' })).not.toBeChecked()
  })

  it('says a task is gone and reads the list again', async () => {
    const user = userEvent.setup()
    let present = true
    await renderTasks(
      server(() => (present ? [makeTask()] : []), {
        'POST /api/tasks/t1/complete': () => {
          present = false
          return failure(404, 'NOT_FOUND', 'No such task.')
        },
      }),
    )
    await user.click(await main().findByRole('checkbox', { name: 'Complete Pay rent' }))
    expect((await screen.findAllByText('Task not found')).length).toBeGreaterThan(0)
    expect(await screen.findByRole('heading', { name: 'Your Inbox is empty' })).toBeInTheDocument()
  })
})

describe('editing in the row', () => {
  it('saves a new title with Enter and returns focus to it', async () => {
    const user = userEvent.setup()
    const task = oneTask()
    const fetch = server(task.list, {
      'PATCH /api/tasks/t1': ({ body }) => task.save(body as Partial<Task>),
    })
    await renderTasks(fetch)
    await user.click(await titleButton())
    const input = main().getByRole('textbox', { name: 'Title of Pay rent' })
    expect(input).toHaveFocus()
    await user.clear(input)
    await user.type(input, '  Pay the rent {Enter}')
    expect(await titleButton('Pay the rent')).toHaveFocus()
    expect(fetch.calls.find((call) => call.method === 'PATCH')?.body).toEqual({
      title: 'Pay the rent',
    })
  })

  it('cancels with Escape and sends nothing for an unchanged title', async () => {
    const user = userEvent.setup()
    const fetch = server(() => [makeTask()])
    await renderTasks(fetch)
    await user.click(await titleButton())
    await user.type(main().getByRole('textbox', { name: 'Title of Pay rent' }), ' more{Escape}')
    expect(await titleButton()).toHaveFocus()
    await user.keyboard('{Enter}{Enter}')
    expect(await titleButton()).toBeInTheDocument()
    expect(fetch.calls.some((call) => call.method === 'PATCH')).toBe(false)
  })

  it('refuses an empty title without asking the server', async () => {
    const user = userEvent.setup()
    const fetch = server(() => [makeTask()])
    await renderTasks(fetch)
    await user.click(await titleButton())
    await user.clear(main().getByRole('textbox', { name: 'Title of Pay rent' }))
    await user.keyboard('{Enter}')
    expect(main().getByRole('alert')).toHaveTextContent('Enter a title.')
    expect(fetch.calls.some((call) => call.method === 'PATCH')).toBe(false)
  })

  it('keeps the old title and what was typed when the save fails', async () => {
    const user = userEvent.setup()
    await renderTasks(
      server(() => [makeTask()], {
        'PATCH /api/tasks/t1': () => failure(500, 'INTERNAL', 'Something broke.'),
      }),
    )
    await user.click(await titleButton())
    const input = main().getByRole('textbox', { name: 'Title of Pay rent' })
    await user.clear(input)
    await user.type(input, 'New words{Enter}')
    expect(await main().findByRole('alert')).toHaveTextContent('Something broke.')
    expect(input).toHaveValue('New words')
    expect(main().getByRole('checkbox', { name: 'Complete Pay rent' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(await titleButton()).toBeInTheDocument()
  })

  it('changes and clears the due date', async () => {
    const user = userEvent.setup()
    const task = oneTask({ dueDate: today })
    const fetch = server(task.list, {
      'PATCH /api/tasks/t1': ({ body }) => task.save(body as Partial<Task>),
    })
    await renderTasks(fetch)
    const next = addDays(today, 3)
    const open = (shown: string) =>
      main().findByRole('button', { name: `Due date of Pay rent: ${shown}` })

    await user.click(await open(formatDay(today, today)))
    const input = main().getByLabelText('Due date of Pay rent', { selector: 'input' })
    fireEvent.change(input, { target: { value: next } })
    await user.keyboard('{Enter}')
    await user.click(await open(formatDay(next, today)))
    fireEvent.change(main().getByLabelText('Due date of Pay rent', { selector: 'input' }), {
      target: { value: '' },
    })
    await user.tab()
    expect(await open('No date')).toBeInTheDocument()
    expect(fetch.calls.filter((call) => call.method === 'PATCH').map((call) => call.body)).toEqual([
      { dueDate: next },
      { dueDate: null },
    ])
  })

  it('changes the priority at once and takes it back when refused', async () => {
    const user = userEvent.setup()
    const answer = deferred()
    const fetch = server(() => [makeTask()], { 'PATCH /api/tasks/t1': answer.handler })
    await renderTasks(fetch)
    const picker = await main().findByRole('combobox', { name: 'Priority of Pay rent' })
    await user.click(picker)
    await user.click(await screen.findByRole('option', { name: 'Urgent' }))
    expect(picker).toHaveTextContent('Urgent')

    await act(async () => answer.resolve(failure(500, 'INTERNAL', 'Something broke.')))
    expect(await screen.findByText('Could not save')).toBeInTheDocument()
    expect(picker).toHaveTextContent('Medium')
    expect(fetch.calls.find((call) => call.method === 'PATCH')?.body).toEqual({
      priority: 'urgent',
    })
  })

  it('asks the dialog bus for the full editor', async () => {
    const user = userEvent.setup()
    await renderTasks(server(() => [makeTask()]))
    await user.click(await main().findByRole('button', { name: 'Edit details of Pay rent' }))
    expect(dialogBus.get()).toEqual({ kind: 'task', mode: 'edit', taskId: 't1' })
  })
})

describe('keyboard', () => {
  it('completes a task and opens its title without a pointer', async () => {
    const user = userEvent.setup()
    const task = oneTask()
    await renderTasks(
      server(task.list, {
        'POST /api/tasks/t1/complete': () => task.save({ status: 'done' }),
      }),
    )
    const title = await titleButton()
    title.focus()
    await user.keyboard('{Enter}')
    expect(main().getByRole('textbox', { name: 'Title of Pay rent' })).toHaveFocus()
    await user.keyboard('{Escape}')
    await user.tab({ shift: true })
    expect(main().getByRole('checkbox', { name: 'Complete Pay rent' })).toHaveFocus()
    await user.keyboard(' ')
    expect(await main().findByRole('checkbox', { name: 'Reopen Pay rent' })).toBeChecked()
  })
})

describe('search and filters', () => {
  it('sends them together, counts the matches and clears in one action', async () => {
    const user = userEvent.setup()
    const fetch = server(() => [makeTask()])
    await renderTasks(fetch)
    await titleButton()
    expect(main().queryByText(/matching/)).toBeNull()
    expect(main().queryByRole('button', { name: 'Clear filters' })).toBeNull()

    await user.type(main().getByRole('searchbox', { name: 'Search tasks' }), 'rent')
    await user.click(main().getByRole('combobox', { name: 'Priority' }))
    await user.click(await screen.findByRole('option', { name: 'High' }))
    await user.click(main().getByRole('combobox', { name: 'Status' }))
    await user.click(await screen.findByRole('option', { name: 'Completed' }))
    await waitFor(() =>
      expect(Object.fromEntries(fetch.queries.at(-1) ?? [])).toEqual({
        view: 'inbox',
        today,
        q: 'rent',
        priority: 'high',
        status: 'done',
      }),
    )
    expect(await main().findByText('1 matching task')).toBeInTheDocument()

    await user.click(main().getByRole('button', { name: 'Clear filters' }))
    expect(main().getByRole('searchbox')).toHaveValue('')
    await waitFor(() => expect(main().queryByText(/matching/)).toBeNull())
    expect(main().queryByRole('button', { name: 'Clear filters' })).toBeNull()
  })

  it('says when nothing matches', async () => {
    const user = userEvent.setup()
    await renderTasks(
      server(() => [], {
        'GET /api/tasks': ({ url }) => Response.json(url.searchParams.has('q') ? [] : [makeTask()]),
      }),
    )
    await titleButton()
    await user.type(main().getByRole('searchbox'), 'zzz')
    expect(await screen.findByRole('heading', { name: 'No tasks match' })).toBeInTheDocument()
    expect(main().getByText('0 matching tasks')).toBeInTheDocument()
  })

  it('does not carry over to another view', async () => {
    const user = userEvent.setup()
    await renderTasks(server(() => []))
    await user.type(await main().findByRole('searchbox'), 'abc')
    await user.click(
      await within(screen.getByRole('navigation', { name: 'Views' })).findByRole('link', {
        name: 'Today, 1 open',
      }),
    )
    expect(main().getByRole('searchbox')).toHaveValue('')
  })
})

describe('a task picked elsewhere', () => {
  it('is scrolled to and marked', async () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    await renderTasks(server(() => [makeTask(), makeTask({ id: 't2', title: 'Other' })]))
    const row = (await titleButton('Other')).closest('li') as HTMLElement
    expect(row).not.toHaveAttribute('data-highlighted')

    act(() => highlightStore.highlight('t2'))
    expect(row).toHaveAttribute('data-highlighted', 'true')
    expect(scroll).toHaveBeenCalledTimes(1)
    expect(scroll.mock.contexts[0]).toBe(row)
  })
})
