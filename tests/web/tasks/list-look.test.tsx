import { screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { localDate } from '../../../src/shared/dates.ts'
import { stubBrowserApis, stubMatchMedia } from '../foundation/helpers.tsx'
import { makeTask } from './fixtures.ts'
import { renderTasks, server } from './helpers.tsx'

const main = () => within(screen.getByRole('main'))

// The first test of the file waits for the screens to be loaded, which takes seconds on a busy
// machine.
vi.setConfig({ testTimeout: 30_000 })
const slow = { timeout: 10_000 }

beforeEach(() => {
  stubMatchMedia({ width: 1280 })
  stubBrowserApis()
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the task list', () => {
  it('hides a row action only where a pointer or the keyboard can bring it back', async () => {
    await renderTasks(server(() => [makeTask()]))
    const edit = await main().findByRole('button', { name: 'Edit details of Pay rent' }, slow)

    // From 768 px with a mouse only: a phone and a touch screen always show it.
    expect(edit).toHaveClass(
      'md:[@media(hover:hover)_and_(pointer:fine)]:opacity-0',
      'group-hover:opacity-100',
      'group-focus-within:opacity-100',
    )
    expect(edit.closest('li')).toHaveClass('group')
  })

  it('keeps a focused control clear of the group heading that stays on top', async () => {
    await renderTasks(server(() => [makeTask()]))
    const edit = await main().findByRole('button', { name: 'Edit details of Pay rent' }, slow)

    // Focus scrolls the control itself into view, so a margin on the row alone does nothing.
    expect(edit.closest('li')).toHaveClass('**:scroll-mt-14')
  })

  it('keeps the checkbox touch area off the title on a narrow screen', async () => {
    await renderTasks(server(() => [makeTask()]))
    const box = await main().findByRole('checkbox', { name: 'Complete Pay rent' }, slow)

    // The area reaches 11 px past the box, so the gap after it has to be wider than that.
    expect(box.closest('li')).toHaveClass('max-md:gap-3')
  })

  it('keeps each group heading on screen and counts its rows beside it', async () => {
    const today = localDate()
    await renderTasks(
      server(() => [
        makeTask({ dueDate: today }),
        makeTask({ id: 't2', title: 'Other', dueDate: today }),
      ]),
    )
    const heading = await main().findByRole('heading', { level: 2, name: 'Today' }, slow)

    expect(heading.parentElement).toHaveClass('sticky', 'top-0', 'bg-canvas')
    expect(heading.parentElement).toHaveTextContent('Today2')
  })
})
