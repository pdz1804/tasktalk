import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { localDate } from '../../../src/shared/dates.ts'
import { THEME_KEY } from '../../../src/web/theme/theme.ts'
import { expectNoViolations } from '../../helpers/axe.ts'
import { expectPieceAccessible, stubBrowserApis, stubMatchMedia } from '../foundation/helpers.tsx'
import { makeTask } from './fixtures.ts'
import { renderTasks, server } from './helpers.tsx'

const main = () => within(screen.getByRole('main'))
const slow = { timeout: 10_000 }

vi.setConfig({ testTimeout: 60_000 })

beforeEach(() => {
  stubMatchMedia({ width: 1280 })
  stubBrowserApis()
  localStorage.clear()
  document.documentElement.className = ''
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe.each(['light', 'dark'] as const)('the task screen in %s', (theme) => {
  it('has no accessibility violations with quick add, progress, badges, bulk actions and delete', async () => {
    // axe measures text on a canvas, which jsdom has none of and says so loudly; null is its answer.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    localStorage.setItem(THEME_KEY, theme)
    const user = userEvent.setup()
    const today = localDate()
    const fetch = server(
      () => [
        makeTask({
          dueDate: today,
          subtaskCount: 3,
          doneSubtaskCount: 1,
          recurrence: { kind: 'daily' },
        }),
        makeTask({ id: 't2', title: 'Other', dueDate: today, labels: ['errand'] }),
      ],
      {
        'GET /api/tasks/counts': () =>
          Response.json({ inbox: 2, today: 2, upcoming: 4, doneToday: 1 }),
      },
    )
    const { container } = await renderTasks(fetch, '/today')
    await main().findByRole('button', { name: 'Edit title: Pay rent' }, slow)
    if (theme === 'dark') expect(document.documentElement).toHaveClass('dark')
    else expect(document.documentElement).not.toHaveClass('dark')
    await expectNoViolations(container)

    await user.click(main().getByRole('button', { name: 'Select' }))
    const toolbar = main().getByRole('toolbar', { name: 'Bulk actions' })
    await user.click(within(toolbar).getByRole('button', { name: 'Select all' }))
    await expectNoViolations(container)

    await user.click(within(toolbar).getByRole('button', { name: 'Delete' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'Delete 2 tasks?' })).toBeInTheDocument()
    await expectPieceAccessible(document.body)
  })
})
