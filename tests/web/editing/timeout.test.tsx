import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { apiFetch } from '../../../src/web/lib/api.ts'
import { expectPieceAccessible } from '../foundation/helpers.tsx'
import { failure, noContent, projects, setUp, setUpBrowser, task, timeout } from './helpers.tsx'

setUpBrowser()

const edit = { kind: 'task', mode: 'edit', taskId: 't1' } as const
const create = { kind: 'task', mode: 'create' } as const
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
const button = (name: string) => screen.getByRole('button', { name })
const box = (name: string) => screen.getByRole('textbox', { name })
const taskGets = (t: ReturnType<typeof setUp>) =>
  t.sent('GET').filter((call) => call.path === '/api/tasks/t1')
const projectGets = (t: ReturnType<typeof setUp>) =>
  t.sent('GET').filter((call) => call.path === '/api/projects')

async function openEdit(t: ReturnType<typeof setUp>) {
  await t.open(edit)
  await screen.findByRole('textbox', { name: 'Title' })
}

describe('recovering from a timed-out write', () => {
  it('keeps an edited task, checks the server on Try again, then lets the person save again', async () => {
    const lost = timeout()
    let patches = 0
    const t = setUp({
      'PATCH /api/tasks/t1': () => {
        patches += 1
        if (patches === 1) return lost()
        return Response.json({ ...task, title: 'Pay rent today' })
      },
    })
    await openEdit(t)
    const before = taskGets(t).length
    await t.user.type(box('Title'), ' today')
    await t.user.click(button('Save'))

    expect(await screen.findByRole('alert')).toHaveTextContent(/outcome is unknown/i)
    expect(box('Title')).toHaveValue('Pay rent today')
    expect(patches).toBe(1)
    expect(taskGets(t)).toHaveLength(before)
    expect(button('Save')).toBeDisabled()
    await expectPieceAccessible(screen.getByRole('dialog', { name: 'Edit task' }))

    await t.user.click(button('Try again'))

    expect(await screen.findByText(/does not have this change yet/i)).toBeInTheDocument()
    expect(taskGets(t)).toHaveLength(before + 1)
    expect(patches).toBe(1)
    expect(box('Title')).toHaveValue('Pay rent today')

    await t.user.click(button('Save again'))

    await closed()
    expect(patches).toBe(2)
    expect(t.sent('PATCH')[1]?.body).toEqual({ title: 'Pay rent today' })
    expect(t.invalidated()).toBe(true)
  })

  it('closes as saved when the check finds the edited task changed after all', async () => {
    const lost = timeout()
    let patches = 0
    let applied = false
    const t = setUp({
      'GET /api/tasks/t1': () =>
        Response.json(applied ? { ...task, title: 'Pay rent today' } : task),
      'PATCH /api/tasks/t1': () => {
        patches += 1
        applied = true
        return lost()
      },
    })
    await openEdit(t)
    await t.user.type(box('Title'), ' today')
    await t.user.click(button('Save'))
    await screen.findByText(/outcome is unknown/i)

    await t.user.click(button('Try again'))

    await closed()
    expect(patches).toBe(1)
    expect(t.sent('PATCH')).toHaveLength(1)
    expect(t.invalidated()).toBe(true)
  })

  it('shows a failed check without resending the write', async () => {
    const lost = timeout()
    let checks = 0
    let patches = 0
    const t = setUp({
      'GET /api/tasks/t1': () => {
        checks += 1
        if (checks === 2) return lost()
        return Response.json(task)
      },
      'PATCH /api/tasks/t1': () => {
        patches += 1
        return lost()
      },
    })
    await openEdit(t)
    await t.user.type(box('Title'), ' today')
    await t.user.click(button('Save'))
    await screen.findByText(/outcome is unknown/i)

    await t.user.click(button('Try again'))

    expect(await screen.findByText(/Could not check the server/i)).toBeInTheDocument()
    expect(patches).toBe(1)
    expect(box('Title')).toHaveValue('Pay rent today')

    await t.user.click(button('Try again'))

    expect(await screen.findByText(/does not have this change yet/i)).toBeInTheDocument()
    expect(patches).toBe(1)
    expect(box('Title')).toHaveValue('Pay rent today')
  })

  it('keeps a new task and checks the list on Try again before offering to add it again', async () => {
    const lost = timeout()
    let posts = 0
    const t = setUp({
      'GET /api/tasks': () => Response.json([]),
      'POST /api/tasks': () => {
        posts += 1
        if (posts === 1) return lost()
        return Response.json({ ...task, title: 'Buy milk' }, { status: 201 })
      },
    })
    await t.open(create)
    await t.user.type(box('Title'), 'Buy milk')
    await t.user.type(box('Notes'), 'two litres')
    await t.user.click(button('Add task'))

    expect(await screen.findByText(/outcome is unknown/i)).toBeInTheDocument()
    expect(box('Title')).toHaveValue('Buy milk')
    expect(box('Notes')).toHaveValue('two litres')
    expect(posts).toBe(1)
    expect(t.sent('GET').filter((call) => call.path === '/api/tasks')).toHaveLength(1)

    await t.user.click(button('Try again'))

    expect(await screen.findByText(/does not have this change yet/i)).toBeInTheDocument()
    expect(t.sent('GET').filter((call) => call.path === '/api/tasks')).toHaveLength(2)
    expect(posts).toBe(1)
    expect(box('Title')).toHaveValue('Buy milk')

    await t.user.click(button('Add task again'))

    await closed()
    expect(posts).toBe(2)
    expect(t.sent('POST')[1]?.body).toEqual(t.sent('POST')[0]?.body)
    expect(t.sent('POST')[1]?.body).toMatchObject({
      title: 'Buy milk',
      notes: 'two litres',
    })
  })

  it('does not treat a task that existed before the create as the new one', async () => {
    const lost = timeout()
    const existing = {
      ...task,
      id: 'old-task',
      title: 'Buy milk',
      notes: null,
      dueDate: null,
      priority: 'medium',
      labels: [],
    }
    let posts = 0
    const t = setUp({
      'GET /api/tasks': () => Response.json([existing]),
      'POST /api/tasks': () => {
        posts += 1
        return lost()
      },
    })
    await t.open(create)
    await t.user.type(box('Title'), 'Buy milk')
    await t.user.click(button('Add task'))
    await screen.findByText(/outcome is unknown/i)

    await t.user.click(button('Try again'))

    expect(await screen.findByText(/does not have this change yet/i)).toBeInTheDocument()
    expect(posts).toBe(1)
    expect(box('Title')).toHaveValue('Buy milk')
  })

  it('offers to add a task again when the task list could not be read before a timed-out create', async () => {
    const lost = timeout()
    let reads = 0
    let posts = 0
    const t = setUp({
      'GET /api/tasks': () => {
        reads += 1
        return reads === 1 ? failure(500, 'INTERNAL', 'Broke.')() : Response.json([])
      },
      'POST /api/tasks': () => {
        posts += 1
        if (posts === 1) return lost()
        return Response.json({ ...task, id: 'new-task', title: 'Buy milk' }, { status: 201 })
      },
    })
    await t.open(create)
    await t.user.type(box('Title'), 'Buy milk')
    await t.user.click(button('Add task'))
    await screen.findByText(/outcome is unknown/i)
    expect(reads).toBe(1)

    await t.user.click(button('Try again'))

    expect(await screen.findByText(/may or may not have been saved/i)).toBeInTheDocument()
    expect(reads).toBe(1)
    expect(posts).toBe(1)
    expect(box('Title')).toHaveValue('Buy milk')

    await t.user.click(button('Add task again'))

    await closed()
    expect(posts).toBe(2)
    expect(t.invalidated()).toBe(true)
  })

  it('closes a new task when the check finds a matching task with a new id', async () => {
    const lost = timeout()
    const created = {
      ...task,
      id: 'new-task',
      title: 'Buy milk',
      notes: null,
      dueDate: null,
      priority: 'medium',
      labels: [],
    }
    let posts = 0
    let saved = false
    const t = setUp({
      'GET /api/tasks': () => Response.json(saved ? [created] : []),
      'POST /api/tasks': () => {
        posts += 1
        if (posts === 1) {
          saved = true
          return lost()
        }
        return Response.json(created, { status: 201 })
      },
    })
    await t.open(create)
    await t.user.type(box('Title'), 'Buy milk')
    await t.user.click(button('Add task'))
    await screen.findByText(/outcome is unknown/i)

    await t.user.click(button('Try again'))

    await closed()
    expect(posts).toBe(1)
    expect(t.invalidated()).toBe(true)
  })

  it('checks the server for a timed-out task delete and offers to delete again', async () => {
    const lost = timeout()
    let deletes = 0
    const t = setUp({
      'DELETE /api/tasks/t1': () => {
        deletes += 1
        if (deletes === 1) return lost()
        return noContent()
      },
    })
    await openEdit(t)
    await t.user.click(button('Delete'))
    await screen.findByRole('dialog', { name: 'Delete "Pay rent"?' })
    await t.user.click(await screen.findByRole('button', { name: 'Delete task' }))

    expect(await screen.findByText(/outcome is unknown/i)).toBeInTheDocument()
    expect(deletes).toBe(1)
    expect(button('Delete task')).toBeDisabled()

    await t.user.click(button('Try again'))

    expect(await screen.findByText(/does not have this change yet/i)).toBeInTheDocument()
    expect(deletes).toBe(1)
    expect(taskGets(t)).toHaveLength(2)

    await t.user.click(button('Delete task again'))

    await closed()
    expect(deletes).toBe(2)
    expect(t.invalidated()).toBe(true)
  })

  it('closes when a timed-out task delete did happen after all', async () => {
    const lost = timeout()
    let deleted = false
    const t = setUp({
      'GET /api/tasks/t1': () =>
        deleted ? failure(404, 'NOT_FOUND', 'That task was not found.')() : Response.json(task),
      'DELETE /api/tasks/t1': () => {
        deleted = true
        return lost()
      },
    })
    await openEdit(t)
    await t.user.click(button('Delete'))
    await screen.findByRole('dialog', { name: 'Delete "Pay rent"?' })
    await t.user.click(await screen.findByRole('button', { name: 'Delete task' }))
    await screen.findByText(/outcome is unknown/i)

    await t.user.click(button('Try again'))

    await closed()
    expect(t.sent('DELETE')).toHaveLength(1)
    expect(t.invalidated()).toBe(true)
  })

  it('keeps a renamed project, checks the list, then lets the person save again', async () => {
    const lost = timeout()
    let patches = 0
    const t = setUp({
      'PATCH /api/projects/home': () => {
        patches += 1
        if (patches === 1) return lost()
        return Response.json({ ...projects[1], name: 'House' })
      },
    })
    await t.open({ kind: 'project', mode: 'rename', projectId: 'home' })
    const input = await screen.findByRole('textbox', { name: 'Name' })
    await t.user.clear(input)
    await t.user.type(input, 'House{Enter}')

    expect(await screen.findByText(/outcome is unknown/i)).toBeInTheDocument()
    expect(input).toHaveValue('House')
    expect(patches).toBe(1)

    await t.user.click(button('Try again'))

    expect(await screen.findByText(/does not have this change yet/i)).toBeInTheDocument()
    expect(projectGets(t)).toHaveLength(2)
    expect(patches).toBe(1)
    expect(input).toHaveValue('House')

    await t.user.click(button('Save again'))

    await closed()
    expect(patches).toBe(2)
    expect(t.sent('PATCH')[1]?.body).toEqual({ name: 'House' })
    expect(t.invalidated()).toBe(true)
  })

  it('closes a renamed project when the check finds the new name already saved', async () => {
    const lost = timeout()
    let saved = false
    const t = setUp({
      'GET /api/projects': () =>
        Response.json(saved ? [{ ...projects[1], name: 'House' }, projects[0]] : projects),
      'PATCH /api/projects/home': () => {
        saved = true
        return lost()
      },
    })
    await t.open({ kind: 'project', mode: 'rename', projectId: 'home' })
    const input = await screen.findByRole('textbox', { name: 'Name' })
    await t.user.clear(input)
    await t.user.type(input, 'House{Enter}')
    await screen.findByText(/outcome is unknown/i)

    await t.user.click(button('Try again'))

    await closed()
    expect(t.sent('PATCH')).toHaveLength(1)
    expect(t.invalidated()).toBe(true)
  })

  it('keeps a new project and checks the list before offering to create it again', async () => {
    const lost = timeout()
    let posts = 0
    const t = setUp({
      'GET /api/projects': () => Response.json(projects),
      'POST /api/projects': () => {
        posts += 1
        if (posts === 1) return lost()
        return Response.json({ ...projects[1], id: 'garden', name: 'Garden' }, { status: 201 })
      },
    })
    await t.open({ kind: 'project', mode: 'create' })
    const input = await screen.findByRole('textbox', { name: 'Name' })
    await t.user.type(input, 'Garden{Enter}')

    expect(await screen.findByText(/outcome is unknown/i)).toBeInTheDocument()
    expect(input).toHaveValue('Garden')
    expect(posts).toBe(1)

    await t.user.click(button('Try again'))

    expect(await screen.findByText(/does not have this change yet/i)).toBeInTheDocument()
    expect(posts).toBe(1)
    expect(input).toHaveValue('Garden')

    await t.user.click(button('Create again'))

    await closed()
    expect(posts).toBe(2)
    expect(t.sent('POST')[1]?.body).toEqual({ name: 'Garden' })
    expect(t.invalidated()).toBe(true)
  })

  it('does not treat a project that existed before the create as the new one', async () => {
    const lost = timeout()
    let posts = 0
    const t = setUp({
      'GET /api/projects': () => Response.json(projects),
      'POST /api/projects': () => {
        posts += 1
        return lost()
      },
    })
    await t.open({ kind: 'project', mode: 'create' })
    const input = await screen.findByRole('textbox', { name: 'Name' })
    await t.user.type(input, 'home{Enter}')
    await screen.findByText(/outcome is unknown/i)

    await t.user.click(button('Try again'))

    expect(await screen.findByText(/does not have this change yet/i)).toBeInTheDocument()
    expect(posts).toBe(1)
    expect(input).toHaveValue('home')
  })

  it('offers to create a project again when the list could not be read before a timed-out create', async () => {
    const lost = timeout()
    let reads = 0
    let posts = 0
    const t = setUp({
      'GET /api/projects': () => {
        reads += 1
        return reads === 1 ? failure(500, 'INTERNAL', 'Broke.')() : Response.json(projects)
      },
      'POST /api/projects': () => {
        posts += 1
        if (posts === 1) return lost()
        return Response.json({ ...projects[1], id: 'garden', name: 'Garden' }, { status: 201 })
      },
    })
    await t.open({ kind: 'project', mode: 'create' })
    const input = await screen.findByRole('textbox', { name: 'Name' })
    await t.user.type(input, 'Garden{Enter}')
    await screen.findByText(/outcome is unknown/i)
    expect(reads).toBe(1)

    await t.user.click(button('Try again'))

    expect(await screen.findByText(/may or may not have been saved/i)).toBeInTheDocument()
    expect(reads).toBe(1)
    expect(posts).toBe(1)
    expect(input).toHaveValue('Garden')

    await t.user.click(button('Create again'))

    await closed()
    expect(posts).toBe(2)
    expect(t.invalidated()).toBe(true)
  })

  it('closes a new project when the check finds it with a new id', async () => {
    const lost = timeout()
    const garden = { ...projects[1], id: 'garden', name: 'Garden' }
    let posts = 0
    let saved = false
    const t = setUp({
      'GET /api/projects': () => Response.json(saved ? [...projects, garden] : projects),
      'POST /api/projects': () => {
        posts += 1
        if (posts === 1) {
          saved = true
          return lost()
        }
        return Response.json(garden, { status: 201 })
      },
    })
    await t.open({ kind: 'project', mode: 'create' })
    const input = await screen.findByRole('textbox', { name: 'Name' })
    await t.user.type(input, 'Garden{Enter}')
    await screen.findByText(/outcome is unknown/i)

    await t.user.click(button('Try again'))

    await closed()
    expect(posts).toBe(1)
    expect(t.invalidated()).toBe(true)
  })

  it('keeps a project delete, checks the list, then offers to delete again', async () => {
    const lost = timeout()
    let deletes = 0
    const t = setUp({
      'DELETE /api/projects/home': () => {
        deletes += 1
        if (deletes === 1) return lost()
        return noContent()
      },
    })
    await t.open({ kind: 'project', mode: 'delete', projectId: 'home' })
    await t.user.click(await screen.findByRole('button', { name: 'Delete project' }))

    expect(await screen.findByText(/outcome is unknown/i)).toBeInTheDocument()
    expect(deletes).toBe(1)

    await t.user.click(button('Try again'))

    expect(await screen.findByText(/does not have this change yet/i)).toBeInTheDocument()
    expect(projectGets(t)).toHaveLength(2)
    expect(deletes).toBe(1)

    await t.user.click(button('Delete project again'))

    await closed()
    expect(deletes).toBe(2)
    expect(t.invalidated()).toBe(true)
  })

  it('closes when a timed-out project delete did happen after all', async () => {
    const lost = timeout()
    let deleted = false
    const t = setUp({
      'GET /api/projects': () =>
        Response.json(deleted ? projects.filter((item) => item.id !== 'home') : projects),
      'DELETE /api/projects/home': () => {
        deleted = true
        return lost()
      },
    })
    await t.open({ kind: 'project', mode: 'delete', projectId: 'home' })
    await t.user.click(await screen.findByRole('button', { name: 'Delete project' }))
    await screen.findByText(/outcome is unknown/i)

    await t.user.click(button('Try again'))

    await closed()
    expect(t.sent('DELETE')).toHaveLength(1)
    expect(t.invalidated()).toBe(true)
  })

  it('never claims server state for a bus confirmation without a check, and only offers an explicit resubmit', async () => {
    const lost = timeout()
    let deletes = 0
    const t = setUp({
      'DELETE /api/labels/l1': () => {
        deletes += 1
        if (deletes === 1) return lost()
        return noContent()
      },
    })
    const onConfirm = vi.fn(() => apiFetch<void>('/labels/l1', { method: 'DELETE' }))
    await t.open({
      kind: 'confirm',
      title: 'Delete the label "bills"?',
      confirmLabel: 'Delete label',
      destructive: true,
      onConfirm,
    })
    await t.user.click(button('Delete label'))

    expect(await screen.findByText(/outcome is unknown/i)).toBeInTheDocument()
    expect(deletes).toBe(1)
    expect(button('Delete label')).toBeDisabled()

    await t.user.click(button('Try again'))

    expect(await screen.findByText(/could not check/i)).toBeInTheDocument()
    expect(screen.queryByText(/does not have this change yet/i)).toBeNull()
    expect(deletes).toBe(1)
    expect(onConfirm).toHaveBeenCalledTimes(1)

    await t.user.click(button('Delete label again'))

    await closed()
    expect(deletes).toBe(2)
    expect(onConfirm).toHaveBeenCalledTimes(2)
    expect(t.invalidated()).toBe(true)
  })

  it('uses the check and onApplied given to a bus confirmation', async () => {
    const lost = timeout()
    let deletes = 0
    let deleted = false
    const onApplied = vi.fn()
    const t = setUp({
      'DELETE /api/labels/l1': () => {
        deletes += 1
        deleted = true
        return lost()
      },
    })
    const onConfirm = vi.fn(() => apiFetch<void>('/labels/l1', { method: 'DELETE' }))
    await t.open({
      kind: 'confirm',
      title: 'Delete the label "bills"?',
      confirmLabel: 'Delete label',
      destructive: true,
      onConfirm,
      check: async () => (deleted ? 'applied' : 'not-applied'),
      onApplied,
    })
    await t.user.click(button('Delete label'))
    await screen.findByText(/outcome is unknown/i)

    await t.user.click(button('Try again'))

    await closed()
    expect(deletes).toBe(1)
    expect(onApplied).toHaveBeenCalledTimes(1)
    expect(t.invalidated()).toBe(true)
  })

  it('retries a task read that timed out', async () => {
    const lost = timeout()
    let reads = 0
    const t = setUp({
      'GET /api/tasks/t1': () => {
        reads += 1
        if (reads === 1) return lost()
        return Response.json(task)
      },
    })
    await t.open(edit)

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the task')
    expect(reads).toBe(1)
    await t.user.click(button('Try again'))

    expect(await screen.findByRole('textbox', { name: 'Title' })).toHaveValue('Pay rent')
    expect(reads).toBe(2)
  })
})
