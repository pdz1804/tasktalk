import { readFileSync } from 'node:fs'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dialogBus } from '../../../src/web/lib/dialog-bus.ts'
import { completionMs } from '../../../src/web/features/tasks/completion.ts'
import { stubBrowserApis, stubMatchMedia } from '../foundation/helpers.tsx'
import { makeTask } from './fixtures.ts'
import { deferred, renderTasks, server } from './helpers.tsx'

const main = () => within(screen.getByRole('main'))
const root = document.documentElement

// An answered request must release the list before the two-second fallback for unanswered requests.
const answeredTimeout = { timeout: 1_000 }

// The first test of the file waits for the screens to be loaded, which takes seconds on a busy
// machine.
vi.setConfig({ testTimeout: 30_000 })

let watch: MutationObserver | undefined

beforeEach(() => {
  stubBrowserApis()
  // jsdom loads no stylesheet, so the token the app reads is set by hand.
  root.style.setProperty('--dur-done', '250ms')
})
afterEach(() => {
  // Here rather than in the test, so that a failing one leaves nothing watching.
  watch?.disconnect()
  root.style.removeProperty('--dur-done')
  dialogBus.close()
  vi.unstubAllGlobals()
})

/** A list whose one task the server completes at once, noting when the list is asked for. */
async function completeAtOnce(view = '/inbox') {
  let done = false
  const asked: number[] = []
  const fetch = server(() => [], {
    'GET /api/tasks': ({ url }) => {
      asked.push(performance.now())
      const open = url.searchParams.get('status') === 'open'
      return Response.json(
        done && open ? [] : [makeTask({ status: done ? 'done' : 'open', labels: ['errand'] })],
      )
    },
    'POST /api/tasks/t1/complete': () => {
      done = true
      return Response.json(makeTask({ status: 'done' }))
    },
  })
  await renderTasks(fetch, view)
  const box = await main().findByRole(
    'checkbox',
    { name: 'Complete Pay rent' },
    { timeout: 10_000 },
  )
  const clicked = performance.now()
  await userEvent.setup().click(box)
  return { asked, clicked }
}

// A plain look, not a query that throws: it is also used while the page is still loading.
const row = () => document.querySelector('#main [data-task="t1"]')

describe('completing a task in the open list', () => {
  it('keeps the row on screen while the tick, the strike and the fade are seen', async () => {
    stubMatchMedia()
    // Noted as the page changes: a busy machine can be late to look for a row that stays briefly.
    const seen = { fade: false, strike: false, fullTick: false }
    watch = new MutationObserver(() => {
      const item = row()
      if (!item?.classList.contains('opacity-40')) return
      const tick = within(item as HTMLElement).getByRole('checkbox', { name: 'Reopen Pay rent' })
      seen.fade = item.classList.contains('duration-(--dur-done)')
      seen.strike = within(item as HTMLElement)
        .getByText('Pay rent')
        .classList.contains('bg-[length:100%_1px]')
      seen.fullTick = !tick.classList.contains('aria-disabled:opacity-50')
    })
    watch.observe(document.body, { subtree: true, childList: true, attributes: true })
    const { asked, clicked } = await completeAtOnce()

    await waitFor(() => expect(row()).toBeNull(), answeredTimeout)
    expect(seen).toEqual({ fade: true, strike: true, fullTick: true })
    expect((asked[1] as number) - clicked).toBeGreaterThanOrEqual(240)
  })
})

describe('two ticks close together', () => {
  it('does not show the second one undone while its request is still on the way', async () => {
    stubMatchMedia()
    let firstDone = false
    let listed = 0
    const second = deferred()
    const fetch = server(() => [], {
      'GET /api/tasks': () => {
        listed += 1
        return Response.json([
          ...(firstDone ? [] : [makeTask()]),
          makeTask({ id: 't2', title: 'Water plants' }),
        ])
      },
      'POST /api/tasks/t1/complete': () => {
        firstDone = true
        return Response.json(makeTask({ status: 'done' }))
      },
      'POST /api/tasks/t2/complete': second.handler,
    })
    await renderTasks(fetch)
    const first = await main().findByRole(
      'checkbox',
      { name: 'Complete Pay rent' },
      { timeout: 10_000 },
    )
    const secondBox = main().getByRole('checkbox', { name: 'Complete Water plants' })
    // Dispatch both clicks before the first completion can refresh the list on a busy machine.
    act(() => {
      fireEvent.click(first)
      fireEvent.click(secondBox)
    })

    // Well past the motion of both: only the unanswered request can hold the list back now.
    await new Promise((resolve) => setTimeout(resolve, 600))
    expect(main().getByRole('checkbox', { name: 'Reopen Water plants' })).toBeChecked()
    expect(listed).toBe(1)

    second.resolve(Response.json(makeTask({ id: 't2', status: 'done' })))
    await waitFor(() => expect(row()).toBeNull(), answeredTimeout)
  })
})

describe('a completion the server never answers', () => {
  it('holds the other rows and the lists back only for a while', async () => {
    stubMatchMedia()
    let secondDone = false
    const fetch = server(() => [], {
      'GET /api/tasks': () =>
        Response.json([
          makeTask(),
          ...(secondDone ? [] : [makeTask({ id: 't2', title: 'Water plants' })]),
        ]),
      'POST /api/tasks/t1/complete': deferred().handler,
      'POST /api/tasks/t2/complete': () => {
        secondDone = true
        return Response.json(makeTask({ id: 't2', status: 'done' }))
      },
    })
    await renderTasks(fetch)
    const first = await main().findByRole(
      'checkbox',
      { name: 'Complete Pay rent' },
      { timeout: 10_000 },
    )
    const user = userEvent.setup()
    await user.click(first)
    await user.click(main().getByRole('checkbox', { name: 'Complete Water plants' }))

    await waitFor(() => expect(document.querySelector('#main [data-task="t2"]')).toBeNull(), {
      timeout: 5_000,
    })
  })
})

describe('unticking straight away where the row stays', () => {
  it('sends the reopen as well as the completion', async () => {
    stubMatchMedia()
    let done = false
    const sent: string[] = []
    const answer = (status: 'open' | 'done') => () => {
      done = status === 'done'
      sent.push(status)
      return Response.json(makeTask({ status }))
    }
    const fetch = server(() => [], {
      'GET /api/tasks': () => Response.json([makeTask({ status: done ? 'done' : 'open' })]),
      'POST /api/tasks/t1/complete': answer('done'),
      'POST /api/tasks/t1/reopen': answer('open'),
    })
    await renderTasks(fetch)
    const user = userEvent.setup()
    await main().findByRole('checkbox', { name: 'Complete Pay rent' }, { timeout: 10_000 })
    await user.click(main().getByRole('combobox', { name: 'Status' }))
    await user.click(await screen.findByRole('option', { name: 'All' }))
    const box = await main().findByRole('checkbox', { name: 'Complete Pay rent' })

    await user.click(box)
    // Shorter than the motion, long enough for the server to have answered.
    await new Promise((resolve) => setTimeout(resolve, 100))
    await user.click(main().getByRole('checkbox', { name: 'Reopen Pay rent' }))

    await waitFor(() => expect(sent).toEqual(['done', 'open']))
  })
})

describe('completing a task under reduced motion', () => {
  it('lets the row go with no wait', async () => {
    stubMatchMedia({ reducedMotion: true })
    const timers = vi.spyOn(globalThis, 'setTimeout')
    await completeAtOnce()

    await waitFor(() => expect(row()).toBeNull(), answeredTimeout)
    const held = timers.mock.calls.filter(([, ms]) => ms !== undefined && ms > 200 && ms <= 250)
    expect(held).toEqual([])
    timers.mockRestore()
  })
})

describe('the length of the completion motion', () => {
  it('is the motion token, never more than 250 ms', () => {
    stubMatchMedia()
    expect(completionMs(false)).toBe(250)
    root.style.setProperty('--dur-done', '.2s')
    expect(completionMs(false)).toBe(200)
    root.style.setProperty('--dur-done', '900ms')
    expect(completionMs(false)).toBe(250)
  })

  it('is nothing under reduced motion or with no stylesheet', () => {
    expect(completionMs(true)).toBe(0)
    root.style.removeProperty('--dur-done')
    expect(completionMs(false)).toBe(0)
  })

  it('is set to 250 ms or less by the stylesheet', () => {
    const css = readFileSync('src/web/styles/index.css', 'utf8')
    const token = /--dur-done: (\d+)ms;/.exec(css)?.[1]
    expect(Number(token)).toBeLessThanOrEqual(250)
  })
})
