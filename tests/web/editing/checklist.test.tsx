import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Subtask } from '../../../src/shared/subtasks.ts'
import { failure, noContent, setUp, setUpBrowser, subtask, task, timeout } from './helpers.tsx'

setUpBrowser()

const edit = { kind: 'task', mode: 'edit', taskId: 't1' } as const
const addBox = () => screen.findByRole('textbox', { name: 'New checklist item' })
const button = (name: string) => screen.getByRole('button', { name })
const list = () => screen.getByRole('list', { name: 'Checklist items' })

function openWith(items: Subtask[], handlers: Parameters<typeof setUp>[0] = {}) {
  const t = setUp({
    'GET /api/tasks/t1/subtasks': () => Response.json(items),
    ...handlers,
  })
  return t.open(edit).then(async () => {
    await addBox()
    return t
  })
}

describe('task checklist', () => {
  it('shows the items, the count and the limits', async () => {
    const items = [
      subtask({ id: 's1', title: 'Buy stamps', position: 1 }),
      subtask({ id: 's2', title: 'Post letters', done: true, position: 2 }),
    ]
    const t = await openWith(items)

    expect(within(list()).getByText('Buy stamps')).toBeInTheDocument()
    expect(within(list()).getByText('Post letters')).toBeInTheDocument()
    expect(screen.getByText('2 of 20 items')).toBeInTheDocument()
    expect(screen.getByText(/Up to 20 items of 1 to 200 characters/)).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Buy stamps' })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Post letters' })).toBeChecked()
    expect(t.sent('GET').filter((call) => call.path === '/api/tasks/t1/subtasks')).toHaveLength(1)
  })

  it('adds an item with Enter and clears the box', async () => {
    const t = await openWith([], {
      'POST /api/tasks/t1/subtasks': ({ body }) =>
        Response.json(
          subtask({ id: 's2', title: (body as { title: string }).title, position: 1 }),
          {
            status: 201,
          },
        ),
    })

    const input = await addBox()
    await t.user.type(input, '  Buy stamps  {Enter}')

    expect(await within(list()).findByText('Buy stamps')).toBeInTheDocument()
    expect(t.sent('POST')[0]?.body).toEqual({ title: 'Buy stamps' })
    expect(input).toHaveValue('')
    expect(screen.getByText('1 of 20 items')).toBeInTheDocument()
  })

  it('adds an item with the button', async () => {
    const t = await openWith([], {
      'POST /api/tasks/t1/subtasks': () =>
        Response.json(subtask({ id: 's2', title: 'Buy stamps', position: 1 }), { status: 201 }),
    })

    await t.user.type(await addBox(), 'Buy stamps')
    await t.user.click(button('Add item'))

    expect(await within(list()).findByText('Buy stamps')).toBeInTheDocument()
    expect(t.sent('POST')[0]?.body).toEqual({ title: 'Buy stamps' })
  })

  it.each([
    ['', 'Enter a title.'],
    ['a'.repeat(201), 'Use at most 200 characters.'],
  ])('refuses an item title "%s" and sends nothing', async (title, message) => {
    const t = await openWith([])
    const input = await addBox()
    if (title) {
      await t.user.click(input)
      await t.user.paste(title)
    }
    await t.user.click(button('Add item'))

    expect(input).toHaveAccessibleDescription(message)
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input).toHaveValue(title)
    expect(t.sent('POST')).toEqual([])
  })

  it('shows the limit at 20 items and refuses more', async () => {
    const items = Array.from({ length: 20 }, (_, index) =>
      subtask({ id: `s${index + 1}`, title: `Item ${index + 1}`, position: index + 1 }),
    )
    const t = await openWith(items)

    expect(screen.getByText('20 of 20 items')).toBeInTheDocument()
    expect(
      screen.getByText('You have reached the limit of 20 checklist items.'),
    ).toBeInTheDocument()
    expect(await addBox()).toBeDisabled()
    expect(button('Add item')).toBeDisabled()
    expect(t.sent('POST')).toEqual([])
  })

  it('turns the add controls off as soon as the twentieth item is added', async () => {
    const items = Array.from({ length: 19 }, (_, index) =>
      subtask({ id: `s${index + 1}`, title: `Item ${index + 1}`, position: index + 1 }),
    )
    const t = await openWith(items, {
      'POST /api/tasks/t1/subtasks': () =>
        Response.json(subtask({ id: 's20', title: 'Last item', position: 20 }), { status: 201 }),
    })

    await t.user.type(await addBox(), 'Last item')
    await t.user.click(button('Add item'))

    expect(await within(list()).findByText('Last item')).toBeInTheDocument()
    expect(screen.getByText('20 of 20 items')).toBeInTheDocument()
    expect(await addBox()).toBeDisabled()
    expect(button('Add item')).toBeDisabled()
    expect(
      screen.getByText('You have reached the limit of 20 checklist items.'),
    ).toBeInTheDocument()
  })

  it('renames an item and sends only the new title', async () => {
    const t = await openWith([subtask({ id: 's1', title: 'Buy stamps' })], {
      'PATCH /api/tasks/t1/subtasks/s1': ({ body }) =>
        Response.json(subtask({ id: 's1', title: (body as { title: string }).title })),
    })

    await t.user.click(button('Rename Buy stamps'))
    const input = screen.getByRole('textbox', { name: 'New title for Buy stamps' })
    expect(input).toHaveValue('Buy stamps')
    await t.user.clear(input)
    await t.user.type(input, 'Post letters')
    await t.user.click(button('Save new title'))

    expect(await within(list()).findByText('Post letters')).toBeInTheDocument()
    expect(t.sent('PATCH')[0]?.body).toEqual({ title: 'Post letters' })
    expect(screen.queryByRole('textbox', { name: 'New title for Buy stamps' })).toBeNull()
  })

  it('cancels a rename without sending anything', async () => {
    const t = await openWith([subtask({ id: 's1', title: 'Buy stamps' })])

    await t.user.click(button('Rename Buy stamps'))
    const input = screen.getByRole('textbox', { name: 'New title for Buy stamps' })
    await t.user.type(input, ' now')
    await t.user.click(button('Cancel rename'))

    expect(await within(list()).findByText('Buy stamps')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'New title for Buy stamps' })).toBeNull()
    expect(t.sent('PATCH')).toEqual([])
  })

  it('saves a renamed item with Enter', async () => {
    const t = await openWith([subtask({ id: 's1', title: 'Buy stamps' })], {
      'PATCH /api/tasks/t1/subtasks/s1': () =>
        Response.json(subtask({ id: 's1', title: 'Post letters' })),
    })

    await t.user.click(button('Rename Buy stamps'))
    const input = screen.getByRole('textbox', { name: 'New title for Buy stamps' })
    await t.user.clear(input)
    await t.user.type(input, 'Post letters{Enter}')

    expect(await within(list()).findByText('Post letters')).toBeInTheDocument()
    expect(t.sent('PATCH')[0]?.body).toEqual({ title: 'Post letters' })
  })

  it('refuses an empty or too long new title and keeps the box open', async () => {
    const t = await openWith([subtask({ id: 's1', title: 'Buy stamps' })])
    await t.user.click(button('Rename Buy stamps'))
    const input = screen.getByRole('textbox', { name: 'New title for Buy stamps' })
    await t.user.clear(input)
    await t.user.click(button('Save new title'))

    expect(input).toHaveAccessibleDescription('Enter a title.')
    expect(t.sent('PATCH')).toEqual([])

    await t.user.click(input)
    await t.user.paste('a'.repeat(201))
    await t.user.click(button('Save new title'))

    expect(input).toHaveAccessibleDescription('Use at most 200 characters.')
    expect(t.sent('PATCH')).toEqual([])
  })

  it('ticks and unticks an item', async () => {
    let done = false
    const t = await openWith([subtask({ id: 's1', title: 'Buy stamps' })], {
      'PATCH /api/tasks/t1/subtasks/s1': ({ body }) => {
        done = (body as { done: boolean }).done
        return Response.json(subtask({ id: 's1', title: 'Buy stamps', done }))
      },
    })

    const checkbox = screen.getByRole('checkbox', { name: 'Buy stamps' })
    await t.user.click(checkbox)

    expect(checkbox).toBeChecked()
    expect(t.sent('PATCH')[0]?.body).toEqual({ done: true })

    await t.user.click(checkbox)

    expect(checkbox).not.toBeChecked()
    expect(t.sent('PATCH')[1]?.body).toEqual({ done: false })
  })

  it('deletes an item', async () => {
    const t = await openWith([subtask({ id: 's1', title: 'Buy stamps' })], {
      'DELETE /api/tasks/t1/subtasks/s1': noContent,
    })

    await t.user.click(button('Delete Buy stamps'))

    await waitFor(() => expect(screen.queryByText('Buy stamps')).toBeNull())
    expect(t.sent('DELETE')[0]?.path).toBe('/api/tasks/t1/subtasks/s1')
    expect(screen.getByText('0 of 20 items')).toBeInTheDocument()
    expect(t.invalidated()).toBe(true)
  })

  it('keeps the dialog open and reloads the list when an item was removed elsewhere', async () => {
    let items = [subtask({ id: 's1', title: 'Buy stamps' })]
    const t = await openWith(items, {
      'GET /api/tasks/t1/subtasks': () => Response.json(items),
      'DELETE /api/tasks/t1/subtasks/s1': () => {
        items = []
        return failure(404, 'NOT_FOUND', 'That subtask was not found.')()
      },
    })

    await t.user.click(button('Delete Buy stamps'))

    expect(await screen.findByRole('alert')).toHaveTextContent('That subtask was not found.')
    expect(screen.getByRole('dialog', { name: 'Edit task' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('0 of 20 items')).toBeInTheDocument())
    expect(screen.queryByText('Buy stamps')).toBeNull()
  })

  it('closes the dialog when a 404 finds the parent task gone', async () => {
    let parentGone = false
    const t = await openWith([subtask({ id: 's1', title: 'Buy stamps' })], {
      'GET /api/tasks/t1': () =>
        parentGone ? failure(404, 'NOT_FOUND', 'That task was not found.')() : Response.json(task),
      'DELETE /api/tasks/t1/subtasks/s1': failure(
        404,
        'NOT_FOUND',
        'The checklist item no longer exists.',
      ),
    })
    parentGone = true
    await t.user.click(button('Delete Buy stamps'))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(await screen.findAllByText('Task not found')).not.toHaveLength(0)
    expect(t.invalidated()).toBe(true)
  })

  it('keeps the typed item when the server refuses it', async () => {
    const t = await openWith([], {
      'POST /api/tasks/t1/subtasks': failure(
        409,
        'LIMIT_REACHED',
        'A task can have at most 20 checklist items.',
      ),
    })

    const input = await addBox()
    await t.user.type(input, 'Buy stamps{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A task can have at most 20 checklist items.',
    )
    expect(input).toHaveValue('Buy stamps')
    expect(input).toBeEnabled()
    expect(t.sent('POST')).toHaveLength(1)
  })

  it('checks the server on Try again before offering to send a timed-out add', async () => {
    const lost = timeout()
    let posts = 0
    let reads = 0
    const t = setUp({
      'GET /api/tasks/t1/subtasks': () => {
        reads += 1
        return Response.json([])
      },
      'POST /api/tasks/t1/subtasks': () => {
        posts += 1
        if (posts === 1) return lost()
        return Response.json(subtask({ id: 's1', title: 'Buy stamps', position: 1 }), {
          status: 201,
        })
      },
    })
    await t.open(edit)
    const input = await addBox()
    await t.user.type(input, 'Buy stamps{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent(/outcome is unknown/i)
    expect(input).toHaveValue('Buy stamps')
    expect(posts).toBe(1)

    await t.user.click(button('Try again'))

    expect(await screen.findByText(/does not have this change yet/i)).toBeInTheDocument()
    expect(reads).toBe(2)
    expect(posts).toBe(1)
    expect(input).toHaveValue('Buy stamps')

    await t.user.click(button('Add item again'))

    expect(await within(list()).findByText('Buy stamps')).toBeInTheDocument()
    expect(posts).toBe(2)
    expect(input).toHaveValue('')
    expect(screen.queryByText(/outcome is unknown/i)).toBeNull()
  })

  it('finishes a timed-out add when the check finds it already applied', async () => {
    const lost = timeout()
    const applied = subtask({ id: 's1', title: 'Buy stamps', position: 1 })
    let posts = 0
    let saved = false
    const t = setUp({
      'GET /api/tasks/t1/subtasks': () => Response.json(saved ? [applied] : []),
      'POST /api/tasks/t1/subtasks': () => {
        posts += 1
        if (posts === 1) {
          // The server saved it, but the answer was lost.
          saved = true
          return lost()
        }
        return Response.json(applied, { status: 201 })
      },
    })
    await t.open(edit)
    const input = await addBox()
    await t.user.type(input, 'Buy stamps{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent(/outcome is unknown/i)
    expect(input).toHaveValue('Buy stamps')
    expect(posts).toBe(1)

    await t.user.click(button('Try again'))

    expect(await within(list()).findByText('Buy stamps')).toBeInTheDocument()
    expect(posts).toBe(1)
    expect(input).toHaveValue('')
    expect(screen.queryByText(/outcome is unknown/i)).toBeNull()
  })

  it('keeps a renamed item and checks the server before offering to rename it again', async () => {
    const lost = timeout()
    let patches = 0
    let reads = 0
    const t = await openWith([subtask({ id: 's1', title: 'Buy stamps' })], {
      'GET /api/tasks/t1/subtasks': () => {
        reads += 1
        return Response.json([subtask({ id: 's1', title: 'Buy stamps' })])
      },
      'PATCH /api/tasks/t1/subtasks/s1': ({ body }) => {
        patches += 1
        if (patches === 1) return lost()
        return Response.json(subtask({ id: 's1', title: (body as { title: string }).title }))
      },
    })
    await t.user.click(button('Rename Buy stamps'))
    const input = screen.getByRole('textbox', { name: 'New title for Buy stamps' })
    await t.user.clear(input)
    await t.user.type(input, 'Post letters')
    await t.user.click(button('Save new title'))

    expect(await screen.findByText(/outcome is unknown/i)).toBeInTheDocument()
    expect(input).toHaveValue('Post letters')
    expect(patches).toBe(1)

    await t.user.click(button('Try again'))

    expect(await screen.findByText(/does not have this change yet/i)).toBeInTheDocument()
    expect(reads).toBe(2)
    expect(patches).toBe(1)
    expect(input).toHaveValue('Post letters')

    await t.user.click(button('Rename again'))

    expect(await within(list()).findByText('Post letters')).toBeInTheDocument()
    expect(patches).toBe(2)
    expect(screen.queryByRole('textbox', { name: 'New title for Buy stamps' })).toBeNull()
  })

  it('finishes a timed-out rename when the check finds the new title', async () => {
    const lost = timeout()
    let patches = 0
    let saved = false
    const t = await openWith([subtask({ id: 's1', title: 'Buy stamps' })], {
      'GET /api/tasks/t1/subtasks': () =>
        Response.json([subtask({ id: 's1', title: saved ? 'Post letters' : 'Buy stamps' })]),
      'PATCH /api/tasks/t1/subtasks/s1': () => {
        patches += 1
        saved = true
        return lost()
      },
    })
    await t.user.click(button('Rename Buy stamps'))
    const input = screen.getByRole('textbox', { name: 'New title for Buy stamps' })
    await t.user.clear(input)
    await t.user.type(input, 'Post letters')
    await t.user.click(button('Save new title'))
    await screen.findByText(/outcome is unknown/i)

    await t.user.click(button('Try again'))

    expect(await within(list()).findByText('Post letters')).toBeInTheDocument()
    expect(patches).toBe(1)
    expect(screen.queryByRole('textbox', { name: 'New title for Buy stamps' })).toBeNull()
  })

  it('keeps a tick and checks the server before offering to save it again', async () => {
    const lost = timeout()
    let patches = 0
    let done = false
    const t = await openWith([subtask({ id: 's1', title: 'Buy stamps' })], {
      'GET /api/tasks/t1/subtasks': () =>
        Response.json([subtask({ id: 's1', title: 'Buy stamps', done })]),
      'PATCH /api/tasks/t1/subtasks/s1': ({ body }) => {
        patches += 1
        if (patches === 1) return lost()
        done = (body as { done: boolean }).done
        return Response.json(subtask({ id: 's1', title: 'Buy stamps', done }))
      },
    })
    const checkbox = screen.getByRole('checkbox', { name: 'Buy stamps' })
    await t.user.click(checkbox)

    expect(await screen.findByText(/outcome is unknown/i)).toBeInTheDocument()
    expect(patches).toBe(1)
    expect(checkbox).not.toBeChecked()

    await t.user.click(button('Try again'))

    expect(await screen.findByText(/does not have this change yet/i)).toBeInTheDocument()
    expect(patches).toBe(1)
    expect(checkbox).not.toBeChecked()

    await t.user.click(button('Save tick again'))

    await waitFor(() => expect(checkbox).toBeChecked())
    expect(patches).toBe(2)
    expect(t.sent('PATCH')[1]?.body).toEqual({ done: true })
  })

  it('finishes a timed-out tick when the check finds it done', async () => {
    const lost = timeout()
    let patches = 0
    let saved = false
    const t = await openWith([subtask({ id: 's1', title: 'Buy stamps' })], {
      'GET /api/tasks/t1/subtasks': () =>
        Response.json([subtask({ id: 's1', title: 'Buy stamps', done: saved })]),
      'PATCH /api/tasks/t1/subtasks/s1': () => {
        patches += 1
        saved = true
        return lost()
      },
    })
    const checkbox = screen.getByRole('checkbox', { name: 'Buy stamps' })
    await t.user.click(checkbox)
    await screen.findByText(/outcome is unknown/i)

    await t.user.click(button('Try again'))

    await waitFor(() => expect(checkbox).toBeChecked())
    expect(patches).toBe(1)
    expect(screen.queryByText(/outcome is unknown/i)).toBeNull()
  })

  it('keeps a deleted item and checks the server before offering to delete it again', async () => {
    const lost = timeout()
    let deletes = 0
    let items = [subtask({ id: 's1', title: 'Buy stamps' })]
    const t = await openWith([subtask({ id: 's1', title: 'Buy stamps' })], {
      'GET /api/tasks/t1/subtasks': () => Response.json(items),
      'DELETE /api/tasks/t1/subtasks/s1': () => {
        deletes += 1
        if (deletes === 1) return lost()
        items = []
        return noContent()
      },
    })
    await t.user.click(button('Delete Buy stamps'))

    expect(await screen.findByText(/outcome is unknown/i)).toBeInTheDocument()
    expect(deletes).toBe(1)
    expect(within(list()).getByText('Buy stamps')).toBeInTheDocument()

    await t.user.click(button('Try again'))

    expect(await screen.findByText(/does not have this change yet/i)).toBeInTheDocument()
    expect(deletes).toBe(1)
    expect(within(list()).getByText('Buy stamps')).toBeInTheDocument()

    await t.user.click(button('Delete item again'))

    await waitFor(() => expect(screen.queryByText('Buy stamps')).toBeNull())
    expect(deletes).toBe(2)
  })

  it('finishes a timed-out delete when the check finds it gone', async () => {
    const lost = timeout()
    let deletes = 0
    let items = [subtask({ id: 's1', title: 'Buy stamps' })]
    const t = await openWith([subtask({ id: 's1', title: 'Buy stamps' })], {
      'GET /api/tasks/t1/subtasks': () => Response.json(items),
      'DELETE /api/tasks/t1/subtasks/s1': () => {
        deletes += 1
        items = []
        return lost()
      },
    })
    await t.user.click(button('Delete Buy stamps'))
    await screen.findByText(/outcome is unknown/i)

    await t.user.click(button('Try again'))

    await waitFor(() => expect(screen.queryByText('Buy stamps')).toBeNull())
    expect(deletes).toBe(1)
    expect(screen.getByText('0 of 20 items')).toBeInTheDocument()
  })

  it('renders item text as text only', async () => {
    const title = '<b>Not bold</b><img src=x onerror="window.hacked = true">'
    await openWith([subtask({ id: 's1', title })])

    expect(within(list()).getByText(title)).toBeInTheDocument()
    expect(list().querySelector('b')).toBeNull()
    expect(list().querySelector('img')).toBeNull()
  })

  it('retries a checklist that could not be loaded', async () => {
    const broke = failure(500, 'INTERNAL', 'Broke.')
    let reads = 0
    const t = setUp({
      'GET /api/tasks/t1/subtasks': () => {
        reads += 1
        if (reads <= 3) return broke()
        return Response.json([subtask({ id: 's1', title: 'Buy stamps' })])
      },
    })
    await t.open(edit)
    await screen.findByRole('textbox', { name: 'Title' })
    expect(await screen.findByRole('alert')).toHaveTextContent(/Could not load the checklist/)
    await t.user.click(button('Try again'))

    expect(await within(list()).findByText('Buy stamps')).toBeInTheDocument()
  })

  it('moves focus to the next item after deleting one', async () => {
    const first = subtask({ id: 's1', title: 'Buy stamps', position: 1 })
    const second = subtask({ id: 's2', title: 'Post letters', position: 2 })
    let items = [first, second]
    const t = await openWith([first, second], {
      'GET /api/tasks/t1/subtasks': () => Response.json(items),
      'DELETE /api/tasks/t1/subtasks/s1': () => {
        items = [second]
        return noContent()
      },
    })
    await t.user.click(button('Delete Buy stamps'))

    await waitFor(() => expect(within(list()).queryByText('Buy stamps')).toBeNull())
    expect(screen.getByRole('checkbox', { name: 'Post letters' })).toHaveFocus()
  })

  it('moves focus to the add input after deleting the last item', async () => {
    const only = subtask({ id: 's1', title: 'Buy stamps', position: 1 })
    let items = [only]
    const t = await openWith([only], {
      'GET /api/tasks/t1/subtasks': () => Response.json(items),
      'DELETE /api/tasks/t1/subtasks/s1': () => {
        items = []
        return noContent()
      },
    })
    await t.user.click(button('Delete Buy stamps'))

    await waitFor(() => expect(screen.getByText('0 of 20 items')).toBeInTheDocument())
    expect(await addBox()).toHaveFocus()
  })

  it('moves focus to the next item when a rename is cancelled', async () => {
    const first = subtask({ id: 's1', title: 'Buy stamps', position: 1 })
    const second = subtask({ id: 's2', title: 'Post letters', position: 2 })
    const t = await openWith([first, second])
    await t.user.click(button('Rename Buy stamps'))
    await t.user.click(button('Cancel rename'))

    expect(screen.getByRole('checkbox', { name: 'Post letters' })).toHaveFocus()
  })

  it('moves focus to the next item when a rename finishes', async () => {
    const first = subtask({ id: 's1', title: 'Buy stamps', position: 1 })
    const second = subtask({ id: 's2', title: 'Post letters', position: 2 })
    const t = await openWith([first, second], {
      'PATCH /api/tasks/t1/subtasks/s1': ({ body }) =>
        Response.json(subtask({ id: 's1', title: (body as { title: string }).title, position: 1 })),
    })
    await t.user.click(button('Rename Buy stamps'))
    const input = screen.getByRole('textbox', { name: 'New title for Buy stamps' })
    await t.user.clear(input)
    await t.user.type(input, 'Send letter')
    await t.user.click(button('Save new title'))

    expect(await within(list()).findByText('Send letter')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Post letters' })).toHaveFocus()
  })

  it('moves focus to the add input when the last item finishes a rename', async () => {
    const only = subtask({ id: 's1', title: 'Buy stamps', position: 1 })
    const t = await openWith([only], {
      'PATCH /api/tasks/t1/subtasks/s1': ({ body }) =>
        Response.json(subtask({ id: 's1', title: (body as { title: string }).title, position: 1 })),
    })
    await t.user.click(button('Rename Buy stamps'))
    const input = screen.getByRole('textbox', { name: 'New title for Buy stamps' })
    await t.user.clear(input)
    await t.user.type(input, 'Send letter')
    await t.user.click(button('Save new title'))

    expect(await within(list()).findByText('Send letter')).toBeInTheDocument()
    expect(await addBox()).toHaveFocus()
  })

  it('retries a checklist read that timed out', async () => {
    const lost = timeout()
    let reads = 0
    const t = setUp({
      'GET /api/tasks/t1/subtasks': () => {
        reads += 1
        if (reads === 1) return lost()
        return Response.json([subtask({ id: 's1', title: 'Buy stamps' })])
      },
    })
    await t.open(edit)
    await screen.findByRole('textbox', { name: 'Title' })

    expect(await screen.findByRole('alert')).toHaveTextContent(/Could not load the checklist/)
    expect(reads).toBe(1)
    await t.user.click(button('Try again'))

    expect(await within(list()).findByText('Buy stamps')).toBeInTheDocument()
  })
})
