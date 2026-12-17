import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { DialogRequest } from '../../../src/web/lib/dialog-bus.ts'
import { expectPieceAccessible } from '../foundation/helpers.tsx'
import { setUp, setUpBrowser } from './helpers.tsx'

setUpBrowser()

type Setup = ReturnType<typeof setUp>

const opens = (request: DialogRequest) => async (t: Setup) => {
  await t.open(request)
}

/** Every dialog, each brought up the way a person gets to it, with something in it to wait for. */
const dialogs: [string, (t: Setup) => Promise<void>, string][] = [
  ['new task', opens({ kind: 'task', mode: 'create' }), 'Add task'],
  ['edit task', opens({ kind: 'task', mode: 'edit', taskId: 't1' }), 'Save'],
  ['new project', opens({ kind: 'project', mode: 'create' }), 'Create'],
  ['rename project', opens({ kind: 'project', mode: 'rename', projectId: 'home' }), 'Save'],
  [
    'delete project',
    opens({ kind: 'project', mode: 'delete', projectId: 'home' }),
    'Delete project',
  ],
  ['the Inbox notice', opens({ kind: 'project', mode: 'delete', projectId: 'inbox' }), 'OK'],
  [
    'a question asked through the bus',
    opens({ kind: 'confirm', title: 'Sure?', confirmLabel: 'Yes', onConfirm: () => {} }),
    'Yes',
  ],
  [
    'the question before deleting a task',
    async (t) => {
      await t.open({ kind: 'task', mode: 'edit', taskId: 't1' })
      await t.user.click(await screen.findByRole('button', { name: 'Delete' }))
    },
    'Delete task',
  ],
]

/** The dialog on top, once the button that ends it is there. */
async function topDialog(action: string): Promise<HTMLElement> {
  const button = await screen.findByRole('button', { name: action })
  return button.closest<HTMLElement>('[role="dialog"]')!
}

describe.each(dialogs)('%s', (_, show, action) => {
  it('is accessible and keeps Tab inside until Escape closes it', async () => {
    const t = setUp()
    await show(t)
    const dialog = await topDialog(action)
    await expectPieceAccessible(dialog)

    // One round more than there are stops, both ways, so each end is passed.
    const stops = dialog.querySelectorAll('button, input, textarea, [tabindex]').length
    const seen = new Set<Element>()
    for (const shift of [false, true]) {
      for (let press = 0; press <= stops; press++) {
        await t.user.tab({ shift })
        expect(dialog).toContainElement(document.activeElement as HTMLElement)
        seen.add(document.activeElement!)
      }
    }
    expect(seen).toContain(within(dialog).getByRole('button', { name: 'Close' }))
    expect(seen).toContain(within(dialog).getByRole('button', { name: action }))

    await t.user.keyboard('{Escape}')
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
  })
})
