import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { expectPieceAccessible } from '../foundation/helpers.tsx'
import { failure, gone, noContent, setUp, setUpBrowser, task } from './helpers.tsx'

setUpBrowser()

const edit = { kind: 'task', mode: 'edit', taskId: 't1' } as const
const saved = () => Response.json(task)
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
const box = (name: string) => screen.getByRole('textbox', { name })
const button = (name: string) => screen.getByRole('button', { name })

async function openEdit(t: ReturnType<typeof setUp>) {
  await t.open(edit)
  await screen.findByRole('textbox', { name: 'Title' })
}

describe('edit task dialog', () => {
  it('starts from the task as it is', async () => {
    const t = setUp()
    await openEdit(t)

    expect(box('Title')).toHaveValue('Pay rent')
    expect(box('Notes')).toHaveValue('Before noon')
    expect(screen.getByLabelText('Due date')).toHaveValue('2026-03-05')
    expect(screen.getByRole('combobox', { name: 'Priority' })).toHaveTextContent('High')
    expect(button('Remove label bills')).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Project' })).toHaveTextContent('Inbox'),
    )
    await expectPieceAccessible(screen.getByRole('dialog'))
  })

  it('sends only what changed, then closes and refreshes', async () => {
    const t = setUp({ 'PATCH /api/tasks/t1': saved })
    await openEdit(t)

    await t.user.clear(box('Title'))
    await t.user.type(box('Title'), 'Pay the rent{Enter}')

    await closed()
    expect(t.sent('PATCH')[0]?.body).toEqual({ title: 'Pay the rent' })
    expect(t.invalidated()).toBe(true)
  })

  it('clears the due date and notes, moves the project and removes a label', async () => {
    const t = setUp({ 'PATCH /api/tasks/t1': saved })
    await openEdit(t)

    await t.user.click(button('Clear due date'))
    await t.user.clear(box('Notes'))
    await t.user.click(button('Remove label bills'))
    await t.user.click(screen.getByRole('combobox', { name: 'Project' }))
    await t.user.click(await screen.findByRole('option', { name: 'Home' }))
    await t.user.click(button('Save'))

    await closed()
    expect(t.sent('PATCH')[0]?.body).toEqual({
      notes: null,
      dueDate: null,
      projectId: 'home',
      labels: [],
    })
  })

  it('sends nothing when nothing changed', async () => {
    const t = setUp()
    await openEdit(t)
    await t.user.click(button('Save'))

    await closed()
    expect(t.sent('PATCH')).toEqual([])
  })

  it('refuses an empty title and keeps the other changes', async () => {
    const t = setUp()
    await openEdit(t)
    await t.user.clear(box('Title'))
    await t.user.type(box('Notes'), ' sharp')
    await t.user.click(button('Save'))

    expect(box('Title')).toHaveAccessibleDescription('Enter a title.')
    expect(box('Notes')).toHaveValue('Before noon sharp')
    expect(t.sent('PATCH')).toEqual([])
  })

  it('keeps what was typed when the save fails', async () => {
    const t = setUp({
      'PATCH /api/tasks/t1': failure(500, 'INTERNAL', 'Something went wrong on the server.'),
    })
    await openEdit(t)
    await t.user.type(box('Title'), ' today{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong')
    expect(box('Title')).toHaveValue('Pay rent today')
  })

  it.each([
    ['opened', { 'GET /api/tasks/t1': gone }, async () => {}],
    [
      'saved',
      { 'PATCH /api/tasks/t1': gone },
      async (t: ReturnType<typeof setUp>) => {
        await t.user.type(await screen.findByRole('textbox', { name: 'Title' }), '!{Enter}')
      },
    ],
    [
      'deleted',
      { 'DELETE /api/tasks/t1': gone },
      async (t: ReturnType<typeof setUp>) => {
        await t.user.click(await screen.findByRole('button', { name: 'Delete' }))
        await t.user.click(await screen.findByRole('button', { name: 'Delete task' }))
      },
    ],
  ])('closes and refreshes when the task is gone as it is %s', async (_, handlers, act) => {
    const t = setUp(handlers)
    await t.open(edit)
    await act(t)

    await closed()
    expect(await screen.findAllByText('Task not found')).not.toHaveLength(0)
    expect(t.invalidated()).toBe(true)
  })

  it('keeps the dialog when only the chosen project is gone', async () => {
    const t = setUp({
      'PATCH /api/tasks/t1': failure(404, 'NOT_FOUND', 'That project was not found.'),
    })
    await openEdit(t)
    await t.user.click(screen.getByRole('combobox', { name: 'Project' }))
    await t.user.click(await screen.findByRole('option', { name: 'Home' }))
    await t.user.click(button('Save'))

    expect(await screen.findByRole('alert')).toHaveTextContent('That project was not found.')
    expect(box('Title')).toHaveValue('Pay rent')
    expect(screen.queryByText('Task not found')).toBeNull()
  })

  it('offers to try again when the task cannot be loaded', async () => {
    let calls = 0
    const t = setUp({
      // The client retries a server fault twice by itself before it gives up.
      'GET /api/tasks/t1': () =>
        ++calls <= 3 ? failure(500, 'INTERNAL', 'Broke.')() : Response.json(task),
    })
    await t.open(edit)
    await t.user.click(await screen.findByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('textbox', { name: 'Title' })).toHaveValue('Pay rent')
  })

  it('deletes only after a confirmation, and Cancel keeps the edits', async () => {
    const t = setUp({ 'DELETE /api/tasks/t1': noContent })
    await openEdit(t)
    await t.user.type(box('Title'), '!')

    await t.user.click(button('Delete'))
    expect(await screen.findByRole('dialog', { name: 'Delete "Pay rent"?' })).toBeInTheDocument()
    await t.user.click(button('Cancel'))

    await waitFor(() => expect(button('Delete')).toHaveFocus())
    expect(box('Title')).toHaveValue('Pay rent!')
    expect(t.sent('DELETE')).toEqual([])

    await t.user.click(button('Delete'))
    await t.user.click(await screen.findByRole('button', { name: 'Delete task' }))

    await closed()
    expect(t.sent('DELETE')).toHaveLength(1)
    expect(t.invalidated()).toBe(true)
    // Refreshing the lists must not ask for the task that was just deleted.
    expect(t.sent('GET').filter((call) => call.path === '/api/tasks/t1')).toHaveLength(1)
  })

  it('closes only the question on Escape', async () => {
    const t = setUp()
    await openEdit(t)
    await t.user.click(button('Delete'))
    await screen.findByRole('dialog', { name: 'Delete "Pay rent"?' })

    await t.user.keyboard('{Escape}')

    await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1))
    expect(screen.getByRole('dialog', { name: 'Edit task' })).toBeInTheDocument()
  })
})
