import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays, localDate } from '../../../src/shared/dates.ts'
import { dialogBus } from '../../../src/web/lib/dialog-bus.ts'
import { registry } from '../../../src/web/registry.ts'
import { expectNoViolations } from '../../helpers/axe.ts'
import { stubBrowserApis, stubMatchMedia } from '../foundation/helpers.tsx'
import { makeTask } from './fixtures.ts'
import { failure, renderTasks, server } from './helpers.tsx'

const today = localDate()
const main = () => within(screen.getByRole('main'))
const sidebar = () => within(screen.getByRole('navigation', { name: 'Views' }))
const headings = () =>
  main()
    .getAllByRole('heading', { level: 2 })
    .map((heading) => heading.textContent)

beforeEach(() => {
  stubMatchMedia()
  stubBrowserApis()
})
afterEach(() => {
  dialogBus.close()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('installing the task screens', () => {
  it('is picked up by the registry', () => {
    expect(registry.routes.map((route) => route.path)).toEqual(
      expect.arrayContaining(['/', '/inbox', '/today', '/upcoming', '/projects/:projectId']),
    )
  })

  it('sends the start address to the Inbox', async () => {
    const { router } = await renderTasks(
      server(() => []),
      '/',
    )
    expect(await screen.findByRole('heading', { level: 1, name: 'Inbox' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/inbox')
  })
})

describe('what each view asks for and shows', () => {
  it.each([
    ['/inbox', 'Inbox', { view: 'inbox' }],
    ['/today', 'Today', { view: 'today' }],
    ['/upcoming', 'Upcoming', { view: 'upcoming' }],
    ['/projects/p1', 'Home', { view: 'project', projectId: 'p1' }],
    ['/labels/l1', 'Label: errand', { view: 'label', label: 'errand' }],
  ])('%s', async (path, heading, asked) => {
    const fetch = server(() => [makeTask({ dueDate: today })])
    await renderTasks(fetch, path)
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeInTheDocument()
    expect(await main().findByRole('button', { name: 'Edit title: Pay rent' })).toBeInTheDocument()
    expect(Object.fromEntries(fetch.queries.at(-1) ?? [])).toEqual({
      ...asked,
      status: 'open',
      today,
    })
  })

  it('groups the rows and shows date, priority, labels and project', async () => {
    await renderTasks(
      server(() => [
        makeTask({ id: 'a', title: 'Old', dueDate: addDays(today, -2) }),
        makeTask({ id: 'b', title: 'Now', dueDate: today, priority: 'urgent', labels: ['errand'] }),
      ]),
      '/today',
    )
    await main().findByRole('button', { name: 'Edit title: Now' })
    expect(headings()).toEqual(['Overdue', 'Today'])
    const row = main().getByRole('button', { name: 'Edit title: Now' }).closest('li') as HTMLElement
    expect(within(row).getByRole('combobox', { name: 'Priority of Now' })).toHaveTextContent(
      'Urgent',
    )
    expect(within(row).getByText('errand')).toBeInTheDocument()
    expect(within(row).getByText('Inbox')).toBeInTheDocument()
  })

  it('has no accessibility violations', async () => {
    // axe measures text on a canvas, which jsdom has none of and says so loudly; null is its answer.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const { container } = await renderTasks(server(() => [makeTask({ dueDate: today })]))
    await main().findByRole('button', { name: 'Edit title: Pay rent' })
    await sidebar().findByRole('link', { name: 'Home, 3 open' })
    await expectNoViolations(container)
  })
})

describe('loading, empty, failing and missing', () => {
  it('shows a skeleton while the list is on its way', async () => {
    await renderTasks(
      server(() => [], { 'GET /api/tasks': () => new Promise<Response>(() => {}) as never }),
    )
    expect(await screen.findByRole('status', { name: 'Loading tasks' })).toBeInTheDocument()
  })

  it.each([
    ['/inbox', 'Your Inbox is empty'],
    ['/today', 'Nothing due today'],
    ['/upcoming', 'Nothing coming up'],
    ['/projects/p1', 'No tasks in this project'],
    ['/labels/l1', 'No open tasks with this label'],
  ])('offers a next step on an empty %s', async (path, title) => {
    await renderTasks(
      server(() => []),
      path,
    )
    const empty = await screen.findByRole('heading', { name: title })
    expect(
      within(empty.parentElement as HTMLElement).getByRole('button', { name: 'Add task' }),
    ).toBeInTheDocument()
  })

  it('says a failed list can be tried again and recovers', async () => {
    let broken = true
    await renderTasks(
      server(() => [], {
        'GET /api/tasks': () =>
          broken ? failure(500, 'INTERNAL', 'Something broke.') : Response.json([makeTask()]),
      }),
    )
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Something broke.')
    broken = false
    await userEvent.setup().click(within(alert).getByRole('button', { name: 'Try again' }))
    expect(await main().findByRole('button', { name: 'Edit title: Pay rent' })).toBeInTheDocument()
  })

  it('recovers a label view whose labels could not be read', async () => {
    let broken = true
    await renderTasks(
      server(() => [makeTask()], {
        'GET /api/labels': () =>
          broken
            ? failure(500, 'INTERNAL', 'No labels.')
            : Response.json([{ id: 'l1', name: 'errand', createdAt: '2026-01-01', openCount: 1 }]),
      }),
      '/labels/l1',
    )
    const retry = await main().findByRole('button', { name: 'Try again' })
    broken = false
    await userEvent.setup().click(retry)
    expect(await main().findByRole('button', { name: 'Edit title: Pay rent' })).toBeInTheDocument()
  })

  it.each([
    ['/projects/nope', 'Project not found'],
    ['/labels/nope', 'Label not found'],
  ])('says so for %s', async (path, title) => {
    await renderTasks(
      server(() => [], {
        'GET /api/tasks': () => failure(404, 'NOT_FOUND', 'No such project.'),
      }),
      path,
    )
    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go to the Inbox' })).toHaveAttribute('href', '/inbox')
  })
})

describe('sidebar', () => {
  it('lists the views and projects and labels with their open counts, the Inbox once', async () => {
    await renderTasks(server(() => []))
    await sidebar().findByRole('link', { name: 'errand, 1 open' })
    const names = sidebar()
      .getAllByRole('link')
      .map((link) => link.textContent)
    expect(names).toHaveLength(5)
    expect(sidebar().getByRole('link', { name: 'Inbox, 2 open' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(sidebar().getByRole('link', { name: 'Today, 1 open' })).toHaveAttribute('href', '/today')
    expect(sidebar().getByRole('link', { name: 'Upcoming, 4 open' })).toBeInTheDocument()
    expect(sidebar().getByRole('link', { name: 'Home, 3 open' })).toHaveAttribute(
      'href',
      '/projects/p1',
    )
  })

  it('asks the dialog bus for a task, in the open project only', async () => {
    const user = userEvent.setup()
    const { router } = await renderTasks(server(() => []))
    await user.click(await sidebar().findByRole('button', { name: 'Add task' }))
    expect(dialogBus.get()).toEqual({ kind: 'task', mode: 'create' })
    dialogBus.close()

    await user.click(await sidebar().findByRole('link', { name: 'Home, 3 open' }))
    expect(router.state.location.pathname).toBe('/projects/p1')
    await user.click(sidebar().getByRole('button', { name: 'Add task' }))
    expect(dialogBus.get()).toEqual({ kind: 'task', mode: 'create', projectId: 'p1' })
    dialogBus.close()
    await user.click(main().getAllByRole('button', { name: 'Add task' })[0] as HTMLElement)
    expect(dialogBus.get()).toEqual({ kind: 'task', mode: 'create', projectId: 'p1' })
  })

  it('asks for the project dialogs from the button and the row menu', async () => {
    const user = userEvent.setup()
    await renderTasks(server(() => []))
    await user.click(await sidebar().findByRole('button', { name: 'New project' }))
    expect(dialogBus.get()).toEqual({ kind: 'project', mode: 'create' })

    for (const [item, mode] of [
      ['Rename', 'rename'],
      ['Delete', 'delete'],
    ] as const) {
      dialogBus.close()
      await user.click(await sidebar().findByRole('button', { name: 'Actions for project Home' }))
      await user.click(await screen.findByRole('menuitem', { name: item }))
      await waitFor(() =>
        expect(dialogBus.get()).toEqual({ kind: 'project', mode, projectId: 'p1' }),
      )
    }
    expect(sidebar().queryByRole('button', { name: 'Actions for project Inbox' })).toBeNull()
  })

  it('deletes a label only once confirmed, then leaves its view', async () => {
    const user = userEvent.setup()
    const fetch = server(() => [], {
      'DELETE /api/labels/l1': () => new Response(null, { status: 204 }),
    })
    const { router } = await renderTasks(fetch, '/labels/l1')
    await user.click(await sidebar().findByRole('button', { name: 'Actions for label errand' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    await waitFor(() => expect(dialogBus.get()).not.toBeNull())
    const request = dialogBus.get()
    expect(request).toMatchObject({ kind: 'confirm', destructive: true })
    expect(fetch.calls.some((call) => call.method === 'DELETE')).toBe(false)

    if (request?.kind !== 'confirm') throw new Error('no confirmation was asked for')
    await request.onConfirm()
    expect(fetch.calls.some((call) => call.method === 'DELETE')).toBe(true)
    await waitFor(() => expect(router.state.location.pathname).toBe('/inbox'))
  })

  it('hands a refused label delete back to the dialog', async () => {
    const user = userEvent.setup()
    const fetch = server(() => [], {
      'DELETE /api/labels/l1': () => failure(500, 'INTERNAL', 'Something broke.'),
    })
    await renderTasks(fetch)
    await user.click(await sidebar().findByRole('button', { name: 'Actions for label errand' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    await waitFor(() => expect(dialogBus.get()).not.toBeNull())
    const request = dialogBus.get()
    if (request?.kind !== 'confirm') throw new Error('no confirmation was asked for')
    await expect(request.onConfirm()).rejects.toMatchObject({ message: 'Something broke.' })
  })

  it('offers to try again when it cannot be read', async () => {
    let broken = true
    await renderTasks(
      server(() => [], {
        'GET /api/projects': () =>
          broken ? failure(500, 'INTERNAL', 'Broke.') : Response.json([]),
      }),
    )
    const alert = await sidebar().findByRole('alert')
    broken = false
    await userEvent.setup().click(within(alert).getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(sidebar().queryByRole('alert')).toBeNull())
  })
})
