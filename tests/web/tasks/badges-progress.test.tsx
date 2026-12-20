import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays, localDate } from '../../../src/shared/dates.ts'
import { stubBrowserApis, stubMatchMedia } from '../foundation/helpers.tsx'
import { makeTask } from './fixtures.ts'
import { renderTasks, server } from './helpers.tsx'

const today = localDate()
const main = () => within(screen.getByRole('main'))
const rowOf = (title: string) =>
  main()
    .getByRole('button', { name: `Edit title: ${title}` })
    .closest('li') as HTMLElement
const progress = () => main().getByRole('progressbar', { name: 'Today progress' })

beforeEach(() => {
  stubMatchMedia({ width: 1280 })
  stubBrowserApis()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('row badges', () => {
  it('shows the checklist count and a repeat indicator only when they apply', async () => {
    await renderTasks(
      server(() => [
        makeTask({
          id: 'a',
          title: 'Weekly review',
          subtaskCount: 4,
          doneSubtaskCount: 2,
          recurrence: { kind: 'daily' },
        }),
        makeTask({ id: 'b', title: 'Plain task' }),
      ]),
    )

    await main().findByRole('button', { name: 'Edit title: Weekly review' })
    const withBadges = rowOf('Weekly review')
    expect(within(withBadges).getByText('2/4')).toBeInTheDocument()
    expect(within(withBadges).getByText('2 of 4 subtasks done')).toBeInTheDocument()
    expect(withBadges.querySelector('[data-badge="checklist"]')).not.toBeNull()
    expect(withBadges.querySelector('[data-badge="repeat"]')).not.toBeNull()
    expect(within(withBadges).getByText('Repeats')).toBeInTheDocument()

    const plain = rowOf('Plain task')
    expect(plain.querySelector('[data-badge]')).toBeNull()
    expect(within(plain).queryByText('Repeats')).toBeNull()
  })
})

describe("today's progress", () => {
  it('shows done of done plus today independently of the list filters', async () => {
    const user = userEvent.setup()
    const fetch = server(() => [makeTask({ priority: 'low' })], {
      'GET /api/tasks/counts': () =>
        Response.json({ inbox: 2, today: 2, upcoming: 4, doneToday: 1 }),
    })
    await renderTasks(fetch, '/today')
    await main().findByRole('button', { name: 'Edit title: Pay rent' })

    expect(progress()).toHaveAttribute('aria-valuenow', '1')
    expect(progress()).toHaveAttribute('aria-valuemax', '3')
    expect(progress()).toHaveAttribute('aria-valuetext', '1 of 3')
    expect(progress()).toHaveTextContent('1 of 3')

    await user.click(main().getByRole('combobox', { name: 'Priority' }))
    await user.click(await screen.findByRole('option', { name: 'High' }))
    await waitFor(() =>
      expect(Object.fromEntries(fetch.queries.at(-1) ?? [])).toMatchObject({ priority: 'high' }),
    )
    expect(progress()).toHaveAttribute('aria-valuenow', '1')
    expect(progress()).toHaveAttribute('aria-valuemax', '3')
    expect(progress()).toHaveTextContent('1 of 3')
  })

  it('shows an empty ring and the empty-day message when both counts are zero', async () => {
    await renderTasks(
      server(() => [], {
        'GET /api/tasks/counts': () =>
          Response.json({ inbox: 0, today: 0, upcoming: 0, doneToday: 0 }),
      }),
      '/today',
    )
    await main().findByRole('progressbar', { name: 'Today progress' })
    expect(progress()).toHaveAttribute('aria-valuenow', '0')
    expect(progress()).toHaveAttribute('aria-valuemax', '1')
    expect(progress()).toHaveAttribute('aria-valuetext', 'No tasks due or done today')
    expect(progress()).toHaveTextContent('No tasks due or done today')
    const ring = progress().querySelectorAll('circle')[1] as SVGCircleElement
    expect(Number(ring.getAttribute('stroke-dashoffset'))).toBeCloseTo(2 * Math.PI * 16, 3)
  })

  it('asks counts with the local date and time zone and refreshes when the zone changes', async () => {
    let zone = 'America/New_York'
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(
      () => ({ timeZone: zone }) as Intl.ResolvedDateTimeFormatOptions,
    )
    const asked: URLSearchParams[] = []
    const fetch = server(() => [makeTask({ dueDate: today })], {
      'GET /api/tasks/counts': ({ url }) => {
        asked.push(url.searchParams)
        const counts =
          url.searchParams.get('timeZone') === 'Asia/Tokyo'
            ? { inbox: 0, today: 0, upcoming: 0, doneToday: 2 }
            : { inbox: 2, today: 1, upcoming: 0, doneToday: 1 }
        return Response.json(counts)
      },
    })
    const { queryClient } = await renderTasks(fetch, '/today')
    await waitFor(() => expect(progress()).toHaveTextContent('1 of 2'))
    expect(asked.at(-1)?.get('today')).toBe(today)
    expect(asked.at(-1)?.get('timeZone')).toBe('America/New_York')
    const firstKey = ['tasks', 'counts', today, 'America/New_York']
    expect(queryClient.getQueryCache().find({ queryKey: firstKey, exact: true })).toBeDefined()

    zone = 'Asia/Tokyo'
    act(() => {
      window.dispatchEvent(new Event('timezonechange'))
    })
    await waitFor(() => expect(progress()).toHaveTextContent('2 of 2'))
    expect(asked.at(-1)?.get('timeZone')).toBe('Asia/Tokyo')
    const nextKey = ['tasks', 'counts', today, 'Asia/Tokyo']
    expect(queryClient.getQueryCache().find({ queryKey: nextKey, exact: true })).toBeDefined()
  })

  it('refreshes counts when the local date changes', async () => {
    const fetch = server(() => [makeTask({ dueDate: today })], {
      'GET /api/tasks/counts': ({ url }) =>
        Response.json(
          url.searchParams.get('today') === today
            ? { inbox: 0, today: 1, upcoming: 0, doneToday: 1 }
            : { inbox: 0, today: 2, upcoming: 0, doneToday: 1 },
        ),
    })
    const { queryClient } = await renderTasks(fetch, '/today')
    await waitFor(() => expect(progress()).toHaveTextContent('1 of 2'))

    const tomorrow = addDays(today, 1)
    const [year, month, day] = tomorrow.split('-').map(Number) as [number, number, number]
    vi.useFakeTimers({ now: new Date(year, month - 1, day, 12), toFake: ['Date'] })
    act(() => {
      window.dispatchEvent(new Event('focus'))
    })
    await waitFor(() => expect(progress()).toHaveTextContent('1 of 3'))
    expect(
      queryClient.getQueryCache().find({ queryKey: ['tasks', 'counts', tomorrow], exact: false }),
    ).toBeDefined()
  })
})
