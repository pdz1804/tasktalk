import { act, screen, waitFor } from '@testing-library/react'
import { flushSync } from 'react-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { dialogBus } from '../../../src/web/lib/dialog-bus.ts'
import type { DialogRequest } from '../../../src/web/lib/dialog-bus.ts'
import { stubMatchMedia } from '../foundation/helpers.tsx'
import { setUp, setUpBrowser } from './helpers.tsx'

setUpBrowser()

let stopRendering: () => void = () => {}
afterEach(() => stopRendering())

const requests: [string, DialogRequest][] = [
  ['new task', { kind: 'task', mode: 'create' }],
  ['edit task', { kind: 'task', mode: 'edit', taskId: 't1' }],
  ['new project', { kind: 'project', mode: 'create' }],
  ['delete project', { kind: 'project', mode: 'delete', projectId: 'home' }],
  ['Inbox', { kind: 'project', mode: 'rename', projectId: 'inbox' }],
  ['confirm', { kind: 'confirm', title: 'Sure?', confirmLabel: 'Yes', onConfirm: () => {} }],
]

/** A phone with the sidebar slid over the page, which also closes on Escape. */
async function openMenu() {
  stubMatchMedia({ width: 360 })
  const t = setUp()
  const menu = await screen.findByRole('button', { name: 'Menu' })
  // A browser renders between two listeners of one key press, so a closed dialog is gone before
  // the event goes on. A test batches renders unless told to do the same. Subscribed after the
  // app is on screen, so it runs after React has heard of the change.
  stopRendering = dialogBus.subscribe(() => flushSync(() => {}))
  await t.user.click(menu)
  const asker = screen.getByRole('button', { name: 'From the sidebar' })
  asker.focus()
  const sidebarOpen = () => expect(menu).toHaveAttribute('aria-expanded', 'true')
  return { ...t, asker, sidebarOpen, menu }
}

describe('a dialog over the open phone menu', () => {
  it.each(requests)('%s: Escape closes the dialog and not the menu', async (_, request) => {
    const t = await openMenu()
    act(() => dialogBus.open(request))
    await screen.findByRole('dialog')

    await t.user.keyboard('{Escape}')

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    t.sidebarOpen()
    await waitFor(() => expect(t.asker).toHaveFocus())
  })

  it('keeps the menu open while a list inside the dialog is closed with Escape', async () => {
    const t = await openMenu()
    act(() => dialogBus.open({ kind: 'task', mode: 'create' }))
    await t.user.click(await screen.findByRole('combobox', { name: 'Priority' }))
    await screen.findByRole('listbox')

    await t.user.keyboard('{Escape}')

    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull())
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await t.user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    t.sidebarOpen()
  })
})
