import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stubBrowserApis, stubMatchMedia } from '../foundation/helpers.tsx'
import { renderTasks, server } from './helpers.tsx'

beforeEach(() => {
  stubBrowserApis()
})
afterEach(() => vi.unstubAllGlobals())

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
