import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { dialogBus } from '../../../src/web/lib/dialog-bus.ts'
import type { DialogRequest } from '../../../src/web/lib/dialog-bus.ts'
import { apiFetch } from '../../../src/web/lib/api.ts'
import { sessionGone } from '../foundation/helpers.tsx'
import { failure, held, noContent, setUp, setUpBrowser, task } from './helpers.tsx'

setUpBrowser()

type Setup = ReturnType<typeof setUp>

const button = (name: string) => screen.getByRole('button', { name })
const broke = failure(500, 'INTERNAL', 'Something went wrong on the server.')
const edit = { kind: 'task', mode: 'edit', taskId: 't1' } as const

const saves: [string, DialogRequest, string, string, string][] = [
  ['a new task', { kind: 'task', mode: 'create' }, 'POST /api/tasks', 'Title', 'Add task'],
  ['an edited task', edit, 'PATCH /api/tasks/t1', 'Title', 'Save'],
  ['a new project', { kind: 'project', mode: 'create' }, 'POST /api/projects', 'Name', 'Create'],
  [
    'a renamed project',
    { kind: 'project', mode: 'rename', projectId: 'home' },
    'PATCH /api/projects/home',
    'Name',
    'Save',
  ],
]

/** Opens the dialog, types and submits; the answer is held back. */
async function submitAndWait(request: DialogRequest, route: string, field: string, submit: string) {
  const reply = held()
  const t = setUp({ [route]: reply.handler })
  await t.open(request)
  const input = await screen.findByRole('textbox', { name: field })
  await t.user.type(input, ' typed')
  await t.user.click(button(submit))
  return { ...t, ...reply, input }
}

describe('a save that is still out', () => {
  it.each(saves)(
    'keeps the dialog of %s open, and the text when it fails',
    async (_, request, route, field, submit) => {
      const t = await submitAndWait(request, route, field, submit)
      const typed = (t.input as HTMLInputElement).value

      await t.user.keyboard('{Escape}')
      await t.user.click(button('Close'))
      expect(button('Cancel')).toBeDisabled()
      await t.user.click(button('Cancel'))
      expect(screen.getByRole('dialog')).toBeInTheDocument()

      act(() => t.answer(broke()))

      expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong')
      expect(t.input).toHaveValue(typed)
      expect(t.input).toBeEnabled()
      await t.user.click(button('Cancel'))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    },
  )

  // A browser takes focus to the page body when the focused control is switched off; jsdom leaves
  // it on the control, so what is asked for is that the dialog itself has taken it.
  it.each(saves)('holds focus on the dialog of %s', async (_, request, route, field, submit) => {
    const t = await submitAndWait(request, route, field, submit)
    expect(screen.getByRole('dialog')).toHaveFocus()

    act(() => t.answer(broke()))
    await screen.findByRole('alert')
    await waitFor(() => expect(button(submit)).toHaveFocus())
  })

  it('holds focus on a confirmation while it is out', async () => {
    const reply = held()
    const t = setUp({ 'DELETE /api/projects/home': reply.handler })
    await t.open({ kind: 'project', mode: 'delete', projectId: 'home' })
    await t.user.click(await screen.findByRole('button', { name: 'Delete project' }))

    expect(screen.getByRole('dialog')).toHaveFocus()
  })

  it.each(saves)(
    'takes no more input into the dialog of %s',
    async (_, request, route, field, submit) => {
      await submitAndWait(request, route, field, submit)
      const dialog = within(screen.getByRole('dialog'))
      const controls = [
        ...dialog.getAllByRole('textbox'),
        ...dialog.queryAllByRole('combobox'),
        ...dialog.getAllByRole('button').filter((item) => item.ariaLabel !== 'Close'),
      ]

      controls.forEach((control) => expect(control).toBeDisabled())
    },
  )
})

describe('the lists of a task that is being saved', () => {
  // A browser sends the pointer to a list's button even inside a switched-off fieldset, and the
  // list opens on it; a simulated click would not get that far.
  it.each(['Priority', 'Project'])('does not open %s', async (name) => {
    await submitAndWait(edit, 'PATCH /api/tasks/t1', 'Title', 'Save')

    fireEvent.pointerDown(screen.getByRole('combobox', { name }), {
      button: 0,
      ctrlKey: false,
      pointerType: 'mouse',
    })

    expect(screen.queryByRole('listbox')).toBeNull()
  })
})

const deletions: [string, DialogRequest, string, string, (t: Setup) => Promise<void>][] = [
  [
    'a task',
    edit,
    'DELETE /api/tasks/t1',
    'Delete task',
    async (t) => t.user.click(await screen.findByRole('button', { name: 'Delete' })),
  ],
  [
    'a project',
    { kind: 'project', mode: 'delete', projectId: 'home' },
    'DELETE /api/projects/home',
    'Delete project',
    async () => {},
  ],
  [
    'what another feature asked about',
    {
      kind: 'confirm',
      title: 'Delete the label?',
      confirmLabel: 'Delete label',
      onConfirm: () => apiFetch<void>('/labels/l1', { method: 'DELETE' }),
    },
    'DELETE /api/labels/l1',
    'Delete label',
    async () => {},
  ],
]

describe('a deletion that is still out', () => {
  it.each(deletions)(
    'cannot be cancelled once sent: %s',
    async (_, request, route, confirm, ask) => {
      const answer = held()
      const t = setUp({ [route]: answer.handler })
      await t.open(request)
      await ask(t)
      await t.user.click(await screen.findByRole('button', { name: confirm }))

      expect(button('Cancel')).toBeDisabled()
      await t.user.click(button('Cancel'))
      await t.user.keyboard('{Escape}')
      await t.user.click(button('Close'))
      expect(button(confirm)).toBeInTheDocument()

      act(() => answer.answer(noContent()))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    },
  )
})

describe('a lost session', () => {
  it('forgets the dialog, so the next sign-in does not open it again', async () => {
    const t = setUp({ 'POST /api/tasks': sessionGone })
    await t.open({ kind: 'task', mode: 'create' })
    await t.user.type(screen.getByRole('textbox', { name: 'Title' }), 'x{Enter}')

    expect(await screen.findByText('Sign in')).toBeInTheDocument()
    expect(dialogBus.get()).toBeNull()
  })
})

describe('focus and error text', () => {
  it('starts an edit on the title once the task has arrived', async () => {
    const answer = held()
    const t = setUp({ 'GET /api/tasks/t1': answer.handler })
    await t.open(edit)
    await screen.findByRole('status', { name: 'Loading' })

    act(() => answer.answer(Response.json(task)))

    const title = await screen.findByRole('textbox', { name: 'Title' })
    await waitFor(() => expect(title).toHaveFocus())
  })

  it('links the error of a list to the list', async () => {
    const t = setUp({
      'POST /api/tasks': failure(400, 'VALIDATION_ERROR', 'Some fields are not valid.', {
        projectId: 'Pick another project.',
        priority: 'Pick another priority.',
      }),
    })
    await t.open({ kind: 'task', mode: 'create' })
    await t.user.type(screen.getByRole('textbox', { name: 'Title' }), 'x{Enter}')

    const project = screen.getByRole('combobox', { name: 'Project' })
    await waitFor(() => expect(project).toHaveAccessibleDescription('Pick another project.'))
    expect(project).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('combobox', { name: 'Priority' })).toHaveAccessibleDescription(
      'Pick another priority.',
    )
  })
})
