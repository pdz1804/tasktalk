import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { expectPieceAccessible } from '../foundation/helpers.tsx'
import { failure, setUp, setUpBrowser, task } from './helpers.tsx'

setUpBrowser()

const created = () => Response.json(task, { status: 201 })
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
const box = (name: string) => screen.getByRole('textbox', { name })
const add = () => screen.getByRole('button', { name: 'Add task' })

async function pick(user: ReturnType<typeof setUp>['user'], control: string, option: string) {
  await user.click(screen.getByRole('combobox', { name: control }))
  await user.click(await screen.findByRole('option', { name: option }))
}

describe('new task dialog', () => {
  it('sends every field, closes and refreshes the lists', async () => {
    const t = setUp({ 'POST /api/tasks': created })
    await t.open({ kind: 'task', mode: 'create' })
    await screen.findByRole('button', { name: 'Add label errand' })

    await t.user.type(box('Title'), '  Buy milk ')
    await t.user.type(box('Notes'), 'two litres')
    await t.user.type(screen.getByLabelText('Due date'), '2026-03-07')
    await pick(t.user, 'Priority', 'Urgent')
    await pick(t.user, 'Project', 'Home')
    await t.user.click(screen.getByRole('button', { name: 'Add label errand' }))
    await t.user.type(box('Labels'), 'work{Enter}')
    await t.user.type(box('Labels'), 'dairy')
    await t.user.click(add())

    await closed()
    expect(t.sent('POST')[0]?.body).toEqual({
      title: 'Buy milk',
      notes: 'two litres',
      dueDate: '2026-03-07',
      priority: 'urgent',
      projectId: 'home',
      // Spelled as the existing label, and the name still in the box counts too.
      labels: ['errand', 'Work', 'dairy'],
    })
    expect(t.invalidated()).toBe(true)
  })

  it('needs only a title, and leaves the Inbox to the server', async () => {
    const t = setUp({ 'POST /api/tasks': created })
    await t.open({ kind: 'task', mode: 'create' })
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Project' })).toHaveTextContent('Inbox'),
    )

    await t.user.type(box('Title'), 'Call Ana{Enter}')

    await closed()
    expect(t.sent('POST')[0]?.body).toEqual({
      title: 'Call Ana',
      notes: null,
      dueDate: null,
      priority: 'medium',
      labels: [],
    })
  })

  it('starts in the project it was opened from', async () => {
    const t = setUp({ 'POST /api/tasks': created })
    await t.open({ kind: 'task', mode: 'create', projectId: 'home' })
    await t.user.type(box('Title'), 'Sweep{Enter}')

    await closed()
    expect(t.sent('POST')[0]?.body).toMatchObject({ projectId: 'home' })
  })

  it.each([
    ['an empty title', '   ', '', 'Title', 'Enter a title.'],
    ['a title over 200 characters', 'a'.repeat(201), '', 'Title', 'Use at most 200 characters.'],
    ['notes over 2000 characters', 'ok', 'n'.repeat(2001), 'Notes', 'Use at most 2000 characters.'],
  ])('refuses %s next to the field and sends nothing', async (_, title, notes, field, message) => {
    const t = setUp()
    await t.open({ kind: 'task', mode: 'create' })
    await t.user.click(box('Title'))
    await t.user.paste(title)
    if (notes) {
      await t.user.click(box('Notes'))
      await t.user.paste(notes)
    }
    await t.user.click(add())

    expect(box(field)).toHaveAccessibleDescription(message)
    expect(box(field)).toHaveAttribute('aria-invalid', 'true')
    expect(t.sent('POST')).toEqual([])
  })

  it('refuses a half-typed date instead of dropping it', async () => {
    const t = setUp()
    await t.open({ kind: 'task', mode: 'create' })
    await t.user.type(box('Title'), 'x')
    const date = screen.getByLabelText('Due date')
    // What a browser reports for a date with only the day filled in; jsdom never does.
    Object.defineProperty(date, 'validity', { value: { badInput: true } })
    await t.user.click(add())

    expect(date).toHaveAccessibleDescription('Enter a real date written YYYY-MM-DD.')
    expect(t.sent('POST')).toEqual([])
  })

  it('takes no more than five labels and lets one be removed', async () => {
    const t = setUp()
    await t.open({ kind: 'task', mode: 'create' })
    for (const name of ['errand', 'bills', 'Work', 'phone', 'car']) {
      await t.user.click(await screen.findByRole('button', { name: `Add label ${name}` }))
    }
    await t.user.click(screen.getByRole('button', { name: 'Add label garden' }))

    const chosen = () => within(screen.getByRole('list', { name: 'Labels on this task' }))
    expect(box('Labels')).toHaveAccessibleDescription('Use at most 5 labels.')
    expect(chosen().getAllByRole('button')).toHaveLength(5)

    await t.user.click(screen.getByRole('button', { name: 'Remove label bills' }))
    expect(chosen().getAllByRole('button')).toHaveLength(4)
    expect(box('Labels')).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Add label bills' })).toBeInTheDocument()
  })

  it('refuses a label name over 30 characters', async () => {
    const t = setUp()
    await t.open({ kind: 'task', mode: 'create' })
    await t.user.type(box('Labels'), `${'l'.repeat(31)}{Enter}`)

    expect(box('Labels')).toHaveAccessibleDescription('Use at most 30 characters.')
    expect(screen.queryByRole('list', { name: 'Labels on this task' })).toBeNull()
  })

  it('shows field errors from the server next to the field and keeps what was typed', async () => {
    const t = setUp({
      'POST /api/tasks': failure(400, 'VALIDATION_ERROR', 'Some fields are not valid.', {
        title: 'Not that title.',
        'labels.0': 'Not that label.',
      }),
    })
    await t.open({ kind: 'task', mode: 'create' })
    await t.user.type(box('Title'), 'Buy milk{Enter}')

    await waitFor(() => expect(box('Title')).toHaveAccessibleDescription('Not that title.'))
    expect(box('Labels')).toHaveAccessibleDescription('Not that label.')
    expect(box('Title')).toHaveValue('Buy milk')
    expect(t.invalidated()).toBe(false)
  })

  it.each([
    ['a limit', failure(409, 'LIMIT_REACHED', 'You can have at most 100 labels.')],
    [
      'a lost network',
      () => {
        throw new TypeError('offline')
      },
    ],
  ])('keeps the dialog and the text after %s', async (_, handler) => {
    const t = setUp({ 'POST /api/tasks': handler })
    await t.open({ kind: 'task', mode: 'create' })
    await t.user.type(box('Title'), 'Buy milk{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /at most 100 labels|Could not reach the server/,
    )
    expect(box('Title')).toHaveValue('Buy milk')
    expect(add()).toBeEnabled()
  })

  it('says so on the project field when the chosen project is gone', async () => {
    const t = setUp({
      'POST /api/tasks': failure(404, 'NOT_FOUND', 'That project was not found.'),
    })
    await t.open({ kind: 'task', mode: 'create', projectId: 'home' })
    await t.user.type(box('Title'), 'Sweep{Enter}')

    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Project' }).parentElement).toHaveTextContent(
        'That project was not found.',
      ),
    )
    expect(box('Title')).toHaveValue('Sweep')
  })

  it('sends one request however often Save is pressed', async () => {
    let answer: (response: Response) => void = () => {}
    const t = setUp({
      'POST /api/tasks': () =>
        new Promise<Response>((resolve) => (answer = resolve)) as unknown as Response,
    })
    await t.open({ kind: 'task', mode: 'create' })
    await t.user.type(box('Title'), 'Once{Enter}{Enter}')

    expect(add()).toBeDisabled()
    expect(t.sent('POST')).toHaveLength(1)
    answer(created())
    await closed()
  })

  it('holds focus, closes with Escape and gives focus back', async () => {
    const t = setUp()
    const dialog = await t.open({ kind: 'task', mode: 'create' })
    expect(dialog).toContainElement(document.activeElement as HTMLElement)
    for (let i = 0; i < 20; i++) {
      await t.user.tab()
      expect(dialog).toContainElement(document.activeElement as HTMLElement)
    }

    await t.user.keyboard('{Escape}')

    await closed()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Opener' })).toHaveFocus())
  })

  it('has no accessibility violations, also with errors shown', async () => {
    const t = setUp()
    const dialog = await t.open({ kind: 'task', mode: 'create' })
    await screen.findByRole('button', { name: 'Add label errand' })
    await expectPieceAccessible(dialog)
    await t.user.click(add())
    await screen.findByRole('alert')
    await expectPieceAccessible(dialog)
  })
})
