import { screen, waitFor } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { ConfirmDialog } from '../../../src/web/features/editing/confirm-dialog.tsx'
import { apiFetch } from '../../../src/web/lib/api.ts'
import { expectPieceAccessible } from '../foundation/helpers.tsx'
import { failure, noContent, projects, setUp, setUpBrowser } from './helpers.tsx'

setUpBrowser()

const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
const nameBox = () => screen.findByRole('textbox', { name: 'Name' })
const button = (name: string) => screen.getByRole('button', { name })
const create = { kind: 'project', mode: 'create' } as const
const rename = { kind: 'project', mode: 'rename', projectId: 'home' } as const
const remove = { kind: 'project', mode: 'delete', projectId: 'home' } as const
const made = () => Response.json(projects[1], { status: 201 })
const serverFault = failure(500, 'INTERNAL', 'Broke.')
const projectGone = failure(404, 'NOT_FOUND', 'That project was not found.')

describe('project dialogs', () => {
  it('creates a project', async () => {
    const t = setUp({ 'POST /api/projects': made })
    const dialog = await t.open(create)
    await expectPieceAccessible(dialog)
    await t.user.type(await nameBox(), ' Garden {Enter}')

    await closed()
    expect(t.sent('POST')[0]?.body).toEqual({ name: 'Garden' })
    expect(t.invalidated()).toBe(true)
    await waitFor(() => expect(button('Opener')).toHaveFocus())
  })

  it.each([
    ['', 'Enter a project name.'],
    ['p'.repeat(61), 'Use at most 60 characters.'],
  ])('refuses the name "%s" and sends nothing', async (name, message) => {
    const t = setUp()
    await t.open(create)
    const input = await nameBox()
    if (name) await t.user.type(input, name)
    await t.user.click(button('Create'))

    expect(input).toHaveAccessibleDescription(message)
    expect(t.sent('POST')).toEqual([])
  })

  it('shows a taken name next to the field and keeps it', async () => {
    const t = setUp({
      'POST /api/projects': failure(409, 'CONFLICT', 'You already have a project with that name.', {
        name: 'This name is already used.',
      }),
    })
    await t.open(create)
    const input = await nameBox()
    await t.user.type(input, 'home{Enter}')

    await waitFor(() => expect(input).toHaveAccessibleDescription('This name is already used.'))
    expect(input).toHaveValue('home')
  })

  it('renames a project', async () => {
    const t = setUp({ 'PATCH /api/projects/home': made })
    await t.open(rename)
    const input = await nameBox()
    expect(input).toHaveValue('Home')
    await t.user.clear(input)
    await t.user.type(input, 'House{Enter}')

    await closed()
    expect(t.sent('PATCH')[0]?.body).toEqual({ name: 'House' })
    expect(t.invalidated()).toBe(true)
  })

  it('sends nothing when the name is unchanged', async () => {
    const t = setUp()
    await t.open(rename)
    await t.user.type(await nameBox(), '{Enter}')

    await closed()
    expect(t.sent('PATCH')).toEqual([])
  })

  it('deletes a project after saying its tasks move to the Inbox', async () => {
    const t = setUp({ 'DELETE /api/projects/home': noContent })
    await t.open(remove)
    const dialog = await screen.findByRole('dialog', { name: 'Delete "Home"?' })
    expect(dialog).toHaveAccessibleDescription(/tasks move to the Inbox/)
    expect(t.sent('DELETE')).toEqual([])
    await expectPieceAccessible(dialog)

    await t.user.click(button('Delete project'))

    await closed()
    expect(t.sent('DELETE')).toHaveLength(1)
    expect(t.invalidated()).toBe(true)
  })

  it.each([
    ['the page of the deleted project', '/projects/home', noContent, '/inbox'],
    ["another project's page", '/projects/work', noContent, '/projects/work'],
    ['its page when the delete fails', '/projects/home', serverFault, '/projects/home'],
  ])('leaves the person on the right page from %s', async (_, from, answer, to) => {
    const t = setUp({ 'DELETE /api/projects/home': answer }, from)
    await t.open(remove)
    await t.user.click(await screen.findByRole('button', { name: 'Delete project' }))

    if (answer === noContent) await closed()
    else await screen.findByRole('alert')
    await waitFor(() => expect(t.router.state.location.pathname).toBe(to))
  })

  // The button that asked sits in the row of the project, which leaves the page with it.
  it.each([
    ['deleted', noContent],
    ['found already gone', projectGone],
  ])('moves focus to the page once the project is %s', async (_, answer) => {
    const t = setUp({ 'DELETE /api/projects/home': answer })
    await t.open(remove)
    await t.user.click(await screen.findByRole('button', { name: 'Delete project' }))

    await closed()
    await waitFor(() => expect(screen.getByRole('main')).toHaveFocus())
  })

  it.each([
    ['rename', 'The Inbox cannot be renamed.'],
    ['delete', 'The Inbox cannot be deleted.'],
  ] as const)('will not %s the Inbox', async (mode, message) => {
    const t = setUp()
    await t.open({ kind: 'project', mode, projectId: 'inbox' })

    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
    await t.user.click(button('OK'))
    await closed()
  })

  it('shows the server refusing a protected project', async () => {
    const t = setUp({
      'DELETE /api/projects/home': failure(403, 'PROTECTED', 'The Inbox cannot be deleted.'),
    })
    await t.open(remove)
    await t.user.click(await screen.findByRole('button', { name: 'Delete project' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('The Inbox cannot be deleted.')
    expect(button('Delete project')).toBeEnabled()
  })

  it.each([
    ['is not listed', { 'GET /api/projects': () => Response.json([projects[0]]) }, async () => {}],
    [
      'is gone when renamed',
      { 'PATCH /api/projects/home': projectGone },
      async (t: ReturnType<typeof setUp>) => {
        await t.user.type(await nameBox(), 's{Enter}')
      },
    ],
  ])('closes and refreshes when the project %s', async (_, handlers, act) => {
    const t = setUp(handlers)
    await t.open(rename)
    await act(t)

    await closed()
    expect(await screen.findAllByText('Project not found')).not.toHaveLength(0)
    expect(t.invalidated()).toBe(true)
  })

  it('offers to try again when the projects cannot be loaded', async () => {
    let calls = 0
    const t = setUp({
      'GET /api/projects': () =>
        ++calls <= 3 ? failure(500, 'INTERNAL', 'Broke.')() : Response.json(projects),
    })
    await t.open(rename)
    await t.user.click(await screen.findByRole('button', { name: 'Try again' }))

    expect(await nameBox()).toHaveValue('Home')
  })
})

describe('confirm dialog recovery props', () => {
  it('requires check and onApplied together', () => {
    const check = async () => 'applied' as const
    const onApplied = () => {}
    const base = {
      title: 'Delete?',
      confirmLabel: 'Delete',
      onConfirm: () => {},
      onCancel: () => {},
    }
    const paired: ComponentProps<typeof ConfirmDialog> = { ...base, check, onApplied }
    expect(paired.check).toBe(check)
    // @ts-expect-error a check without onApplied could take a verified action as a cancel
    const missingApplied: ComponentProps<typeof ConfirmDialog> = { ...base, check }
    // @ts-expect-error onApplied without check has nothing to verify
    const missingCheck: ComponentProps<typeof ConfirmDialog> = { ...base, onApplied }
    expect(missingApplied).toBeDefined()
    expect(missingCheck).toBeDefined()
  })
})

describe('confirmations asked through the dialog bus', () => {
  const ask = (onConfirm: () => void | Promise<void>) =>
    ({
      kind: 'confirm',
      title: 'Delete the label "bills"?',
      description: 'It is removed from its tasks. No task is deleted.',
      confirmLabel: 'Delete label',
      destructive: true,
      onConfirm,
    }) as const

  it('does nothing until confirmed, then runs the action once and closes', async () => {
    const t = setUp({ 'DELETE /api/labels/l1': noContent })
    const onConfirm = vi.fn(() => apiFetch<void>('/labels/l1', { method: 'DELETE' }))
    const dialog = await t.open(ask(onConfirm))
    expect(dialog).toHaveAccessibleName('Delete the label "bills"?')
    expect(button('Cancel')).toHaveFocus()
    expect(onConfirm).not.toHaveBeenCalled()
    await expectPieceAccessible(dialog)

    await t.user.click(button('Delete label'))

    await closed()
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(t.sent('DELETE')).toHaveLength(1)
    // The caller only supplies the action: the lists are refreshed here.
    expect(t.invalidated()).toBe(true)
  })

  it('leaves everything alone on Cancel or Escape and returns focus', async () => {
    const t = setUp()
    const onConfirm = vi.fn()
    await t.open(ask(onConfirm))
    await t.user.click(button('Cancel'))
    await closed()
    await t.open(ask(onConfirm))
    await t.user.keyboard('{Escape}')
    await closed()

    expect(onConfirm).not.toHaveBeenCalled()
    await waitFor(() => expect(button('Opener')).toHaveFocus())
  })

  it('stays open with the message when the action fails', async () => {
    const t = setUp({
      'DELETE /api/labels/l1': failure(500, 'INTERNAL', 'Something went wrong on the server.'),
    })
    await t.open(ask(() => apiFetch<void>('/labels/l1', { method: 'DELETE' })))
    await t.user.click(button('Delete label'))

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong')
    expect(button('Delete label')).toBeEnabled()
  })

  it('closes, says so and refreshes when what it would delete is gone', async () => {
    const t = setUp({
      'DELETE /api/labels/l1': failure(404, 'NOT_FOUND', 'That label was not found.'),
    })
    await t.open(ask(() => apiFetch<void>('/labels/l1', { method: 'DELETE' })))
    await t.user.click(button('Delete label'))

    await closed()
    expect(await screen.findAllByText('That label was not found.')).not.toHaveLength(0)
    expect(t.invalidated()).toBe(true)
  })
})
