import { readFileSync } from 'node:fs'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dialogBus } from '../../../src/web/lib/dialog-bus.ts'
import { completionMs } from '../../../src/web/features/tasks/completion.ts'
import { stubBrowserApis, stubMatchMedia } from '../foundation/helpers.tsx'
import { makeTask } from './fixtures.ts'
import { renderTasks, server } from './helpers.tsx'

const main = () => within(screen.getByRole('main'))
const root = document.documentElement

beforeEach(() => {
  stubBrowserApis()
  // jsdom loads no stylesheet, so the token the app reads is set by hand.
  root.style.setProperty('--dur-done', '250ms')
})
afterEach(() => {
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
  const box = await main().findByRole('checkbox', { name: 'Complete Pay rent' })
  const clicked = performance.now()
  await userEvent.setup().click(box)
  return { asked, clicked }
}

const row = () => screen.getByRole('main').querySelector('[data-task="t1"]')

describe('completing a task in the open list', () => {
  it('keeps the row on screen while the tick, the strike and the fade are seen', async () => {
    stubMatchMedia()
    const { asked, clicked } = await completeAtOnce()

    expect(row()).toHaveClass('opacity-40', 'duration-(--dur-done)')
    expect(main().getByText('Pay rent')).toHaveClass('bg-[length:100%_1px]')
    const tick = main().getByRole('checkbox', { name: 'Reopen Pay rent' })
    expect(tick).not.toHaveClass('aria-disabled:opacity-50')

    await waitFor(() => expect(row()).toBeNull())
    expect((asked[1] as number) - clicked).toBeGreaterThanOrEqual(240)
  })
})

describe('completing a task under reduced motion', () => {
  it('lets the row go with no wait', async () => {
    stubMatchMedia({ reducedMotion: true })
    const timers = vi.spyOn(globalThis, 'setTimeout')
    await completeAtOnce()

    await waitFor(() => expect(row()).toBeNull())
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
