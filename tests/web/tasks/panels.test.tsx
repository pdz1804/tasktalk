import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dialogBus } from '../../../src/web/lib/dialog-bus.ts'
import { stubBrowserApis, stubMatchMedia } from '../foundation/helpers.tsx'
import { renderTasks, server } from './helpers.tsx'

beforeEach(() => {
  stubBrowserApis()
})
afterEach(() => {
  dialogBus.close()
  vi.unstubAllGlobals()
})

describe('slide-over panels and navigation', () => {
  it('closes the phone menu when a view is picked and gives the page back', async () => {
    stubMatchMedia({ width: 360 })
    const user = userEvent.setup()
    await renderTasks(server(() => []))
    const menu = screen.getByRole('button', { name: 'Menu' })
    await user.click(menu)
    expect(menu).toHaveAttribute('aria-expanded', 'true')

    const views = within(screen.getByRole('navigation', { name: 'Views' }))
    await user.click(await views.findByRole('link', { name: 'Today, 1 open' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Today' })).toBeInTheDocument()
    expect(menu).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('main')).not.toHaveAttribute('inert')
    expect(menu).toHaveFocus()
  })

  it('closes the phone menu when the current view is picked again', async () => {
    stubMatchMedia({ width: 360 })
    const user = userEvent.setup()
    await renderTasks(server(() => []))
    const menu = screen.getByRole('button', { name: 'Menu' })
    await user.click(menu)
    const views = within(screen.getByRole('navigation', { name: 'Views' }))
    await user.click(await views.findByRole('link', { name: 'Inbox, 2 open' }))
    expect(menu).toHaveAttribute('aria-expanded', 'false')
  })

  it.each([
    ['Add task', undefined],
    ['New project', undefined],
    ['Actions for project Home', 'Rename'],
    ['Actions for label errand', 'Delete'],
  ])('closes the phone menu before the dialog from %s', async (button, item) => {
    stubMatchMedia({ width: 360 })
    const user = userEvent.setup()
    await renderTasks(server(() => []))
    const menu = screen.getByRole('button', { name: 'Menu' })
    await user.click(menu)
    const views = within(screen.getByRole('navigation', { name: 'Views' }))
    await user.click(await views.findByRole('button', { name: button }))
    if (item) await user.click(await screen.findByRole('menuitem', { name: item }))
    await waitFor(() => expect(dialogBus.get()).not.toBeNull())
    expect(menu).toHaveAttribute('aria-expanded', 'false')
    // What the dialog will give focus back to is on the page, not in the closed menu.
    expect(dialogBus.opener()).toBe(menu)
  })

  it('closes the chat slide-over when the path changes', async () => {
    stubMatchMedia({ width: 800 })
    const user = userEvent.setup()
    const { router } = await renderTasks(server(() => []))
    await user.click(screen.getByRole('button', { name: 'Chat', expanded: false }))
    const chat = screen.getByRole('complementary', { name: 'Chat' })
    expect(chat).toHaveAttribute('data-open', 'true')

    await act(() => router.navigate('/upcoming'))

    expect(chat).toHaveAttribute('data-open', 'false')
    expect(screen.getByRole('main')).not.toHaveAttribute('inert')
  })
})
