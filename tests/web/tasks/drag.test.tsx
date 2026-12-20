import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { localDate } from '../../../src/shared/dates.ts'
import { stubBrowserApis, stubMatchMedia } from '../foundation/helpers.tsx'
import { makeTask } from './fixtures.ts'
import { renderTasks, server } from './helpers.tsx'

const today = localDate()
const main = () => within(screen.getByRole('main'))

beforeEach(() => {
  stubBrowserApis()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect
}

/** A viewport whose width can change mid-test, with the media query change events a browser sends. */
function stubViewport(initialWidth: number) {
  const state = { width: initialWidth }
  const lists = new Map<string, Set<() => void>>()
  const matches = (query: string) => {
    const minWidth = /\(min-width:\s*([\d.]+)(rem|px)\)/.exec(query)
    return minWidth ? state.width >= Number(minWidth[1]) * (minWidth[2] === 'rem' ? 16 : 1) : false
  }
  vi.stubGlobal('matchMedia', (query: string) => {
    let listeners = lists.get(query)
    if (!listeners) {
      listeners = new Set()
      lists.set(query, listeners)
    }
    const current = listeners
    return {
      media: query,
      get matches() {
        return matches(query)
      },
      addEventListener: (_type: string, listener: () => void) => current.add(listener),
      removeEventListener: (_type: string, listener: () => void) => current.delete(listener),
    }
  })
  return {
    setWidth(width: number) {
      state.width = width
      lists.forEach((listeners) => listeners.forEach((listener) => listener()))
    },
  }
}

function stubRects(
  lookup: (element: Element) => DOMRect | undefined,
  fallback: () => DOMRect = () => rect(0, 0, 0, 0),
) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    return lookup(this) ?? fallback()
  })
}

function bulkServer() {
  return server(() => [makeTask()], {
    'POST /api/tasks/bulk': () => new Response(null, { status: 204 }),
  })
}

const bulkBodies = (fetch: ReturnType<typeof bulkServer>) =>
  fetch.calls.filter((call) => call.path === '/api/tasks/bulk').map((call) => call.body)
const bulkBody = (fetch: ReturnType<typeof bulkServer>) => bulkBodies(fetch)[0]

function mouseDown(handle: HTMLElement, x: number, y: number) {
  fireEvent.mouseDown(handle, { button: 0, clientX: x, clientY: y })
  // Past the four pixel threshold so the drag starts while the pointer is still on the handle.
  fireEvent.mouseMove(document, { clientX: x + 10, clientY: y })
}

function touchDown(handle: HTMLElement, x: number, y: number) {
  const point = (clientX: number, clientY: number) => ({
    identifier: 1,
    target: handle,
    clientX,
    clientY,
  })
  fireEvent.touchStart(handle, { touches: [point(x, y)] })
  fireEvent.touchMove(handle, { touches: [point(x + 10, y)] })
}

function touchPoint(handle: HTMLElement, x: number, y: number) {
  return { identifier: 1, target: handle, clientX: x, clientY: y }
}

async function settleDrag() {
  // New drop targets are measured once they have mounted, and the keyboard sensor starts listening
  // on the next tick.
  await act(async () => {
    await new Promise((done) => setTimeout(done, 10))
  })
}

describe('dragging a task to move it', () => {
  it('drops on a sidebar project with a mouse at desktop width', async () => {
    stubMatchMedia({ width: 1280 })
    const fetch = bulkServer()
    await renderTasks(fetch)
    const drag = await main().findByRole('button', { name: 'Drag Pay rent' })
    stubRects((element) => {
      if (element.matches('[data-task="t1"]')) return rect(500, 300, 400, 60)
      if (element.id === 'main') return rect(300, 0, 900, 800)
      if (element.matches('#sidebar [data-drop-target="project-p1"]')) return rect(20, 300, 200, 40)
      if (element.matches('#sidebar [data-drop-target="today"]')) return rect(20, 350, 200, 40)
      return undefined
    })
    mouseDown(drag, 500, 320)
    fireEvent.mouseMove(document, { clientX: 100, clientY: 320 })
    expect(main().queryByRole('region', { name: 'Move task to' })).toBeNull()
    fireEvent.mouseUp(document, { clientX: 100, clientY: 320 })
    await waitFor(() =>
      expect(bulkBody(fetch)).toEqual({
        action: 'move',
        taskIds: ['t1'],
        projectId: 'p1',
      }),
    )
  })

  it('drops on Today with touch at desktop width and sets the due date', async () => {
    stubMatchMedia({ width: 1280 })
    const fetch = bulkServer()
    await renderTasks(fetch)
    const drag = await main().findByRole('button', { name: 'Drag Pay rent' })
    stubRects((element) => {
      if (element.matches('[data-task="t1"]')) return rect(500, 300, 400, 60)
      if (element.matches('#sidebar [data-drop-target="today"]')) return rect(20, 350, 200, 40)
      if (element.matches('#sidebar [data-drop-target="project-p1"]')) return rect(20, 300, 200, 40)
      return undefined
    })
    touchDown(drag, 500, 320)
    fireEvent.touchMove(drag, { touches: [touchPoint(drag, 100, 365)] })
    fireEvent.touchEnd(drag, { changedTouches: [touchPoint(drag, 100, 365)] })
    await waitFor(() =>
      expect(bulkBody(fetch)).toEqual({
        action: 'setDueDate',
        taskIds: ['t1'],
        dueDate: today,
      }),
    )
  })

  it('drops on a sidebar project with the keyboard at desktop width', async () => {
    stubMatchMedia({ width: 1280 })
    const user = userEvent.setup()
    const fetch = bulkServer()
    await renderTasks(fetch)
    const drag = await main().findByRole('button', { name: 'Drag Pay rent' })
    stubRects((element) => {
      if (element.matches('[data-task="t1"]')) return rect(500, 300, 100, 40)
      if (element.matches('#sidebar [data-drop-target="project-p1"]'))
        return rect(500, 340, 100, 40)
      return undefined
    })
    const live = () => document.querySelector('[role="status"][aria-live="assertive"]')
    drag.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(live()).toHaveTextContent('Picked up Pay rent.'))
    await settleDrag()
    await user.keyboard('{ArrowDown}')
    await waitFor(() => expect(live()).toHaveTextContent('Pay rent moved over Home.'))
    await user.keyboard('{Enter}')
    await waitFor(() => expect(live()).toHaveTextContent('Pay rent dropped on Home.'))
    await waitFor(() =>
      expect(bulkBody(fetch)).toEqual({
        action: 'move',
        taskIds: ['t1'],
        projectId: 'p1',
      }),
    )
  })

  it('shows drop targets in the list on a phone and drops there with a mouse', async () => {
    stubMatchMedia({ width: 360 })
    const fetch = bulkServer()
    await renderTasks(fetch)
    const drag = await main().findByRole('button', { name: 'Drag Pay rent' })
    stubRects((element) => {
      if (element.matches('[data-task="t1"]')) return rect(500, 300, 400, 60)
      if (element.matches('#main [data-drop-target="project-p1"]')) return rect(50, 300, 100, 40)
      if (element.matches('#main [data-drop-target="today"]')) return rect(50, 360, 100, 40)
      return undefined
    })
    mouseDown(drag, 500, 320)
    await main().findByRole('region', { name: 'Move task to' })
    await settleDrag()
    expect(document.querySelector('#main [data-drop-target="project-p1"]')).not.toBeNull()
    expect(screen.queryByRole('button', { name: 'Drag Pay rent' })).not.toBeNull()
    fireEvent.mouseMove(document, { clientX: 80, clientY: 320 })
    fireEvent.mouseUp(document, { clientX: 80, clientY: 320 })
    await waitFor(() =>
      expect(bulkBody(fetch)).toEqual({
        action: 'move',
        taskIds: ['t1'],
        projectId: 'p1',
      }),
    )
  })

  it('drops on Today in the list with touch on a phone', async () => {
    stubMatchMedia({ width: 360 })
    const fetch = bulkServer()
    await renderTasks(fetch)
    const drag = await main().findByRole('button', { name: 'Drag Pay rent' })
    stubRects((element) => {
      if (element.matches('[data-task="t1"]')) return rect(500, 300, 400, 60)
      if (element.matches('#main [data-drop-target="today"]')) return rect(50, 360, 100, 40)
      if (element.matches('#main [data-drop-target="project-p1"]')) return rect(50, 300, 100, 40)
      return undefined
    })
    touchDown(drag, 500, 320)
    await main().findByRole('region', { name: 'Move task to' })
    await settleDrag()
    fireEvent.touchMove(drag, { touches: [touchPoint(drag, 80, 370)] })
    fireEvent.touchEnd(drag, { changedTouches: [touchPoint(drag, 80, 370)] })
    await waitFor(() =>
      expect(bulkBody(fetch)).toEqual({
        action: 'setDueDate',
        taskIds: ['t1'],
        dueDate: today,
      }),
    )
  })

  it('drops on a project in the list with the keyboard on a phone', async () => {
    stubMatchMedia({ width: 360 })
    const user = userEvent.setup()
    const fetch = bulkServer()
    await renderTasks(fetch)
    const drag = await main().findByRole('button', { name: 'Drag Pay rent' })
    stubRects((element) => {
      if (element.matches('[data-task="t1"]')) return rect(500, 300, 100, 40)
      if (element.matches('#main [data-drop-target="project-p1"]')) return rect(500, 340, 100, 40)
      return undefined
    })
    drag.focus()
    await user.keyboard(' ')
    await main().findByRole('region', { name: 'Move task to' })
    await settleDrag()
    await user.keyboard('{ArrowDown}')
    await user.keyboard(' ')
    await waitFor(() =>
      expect(bulkBody(fetch)).toEqual({
        action: 'move',
        taskIds: ['t1'],
        projectId: 'p1',
      }),
    )
  })

  it('keeps the sidebar target working after a drag on a phone layout', async () => {
    const viewport = stubViewport(360)
    const fetch = bulkServer()
    await renderTasks(fetch)
    const drag = await main().findByRole('button', { name: 'Drag Pay rent' })
    stubRects((element) => {
      if (element.matches('[data-task="t1"]')) return rect(500, 300, 400, 60)
      if (element.matches('#main [data-drop-target="project-p1"]')) return rect(50, 300, 100, 40)
      if (element.matches('#main [data-drop-target="today"]')) return rect(50, 360, 100, 40)
      if (element.matches('#sidebar [data-drop-target="project-p1"]')) return rect(20, 300, 200, 40)
      if (element.matches('#sidebar [data-drop-target="today"]')) return rect(20, 350, 200, 40)
      return undefined
    })
    mouseDown(drag, 500, 320)
    await main().findByRole('region', { name: 'Move task to' })
    await settleDrag()
    fireEvent.mouseMove(document, { clientX: 80, clientY: 320 })
    fireEvent.mouseUp(document, { clientX: 80, clientY: 320 })
    await waitFor(() => expect(bulkBodies(fetch)).toHaveLength(1))

    await act(async () => viewport.setWidth(1280))
    await waitFor(() => expect(main().queryByRole('region', { name: 'Move task to' })).toBeNull())
    const again = await main().findByRole('button', { name: 'Drag Pay rent' })
    mouseDown(again, 500, 320)
    fireEvent.mouseMove(document, { clientX: 100, clientY: 320 })
    fireEvent.mouseUp(document, { clientX: 100, clientY: 320 })
    await waitFor(() => expect(bulkBodies(fetch)).toHaveLength(2))
    expect(bulkBodies(fetch)[1]).toEqual({
      action: 'move',
      taskIds: ['t1'],
      projectId: 'p1',
    })
  })

  it('does not drop on a target the dragged row overlaps while the pointer is elsewhere', async () => {
    stubMatchMedia({ width: 1280 })
    const fetch = bulkServer()
    await renderTasks(fetch)
    const drag = await main().findByRole('button', { name: 'Drag Pay rent' })
    stubRects((element) => {
      if (element.matches('[data-task="t1"]')) return rect(500, 300, 400, 60)
      if (element.matches('#sidebar [data-drop-target="project-p1"]'))
        return rect(700, 340, 100, 40)
      return undefined
    })
    mouseDown(drag, 500, 320)
    fireEvent.mouseMove(document, { clientX: 500, clientY: 345 })
    fireEvent.mouseUp(document, { clientX: 500, clientY: 345 })
    await settleDrag()
    expect(bulkBodies(fetch)).toHaveLength(0)
  })

  it('shows the list targets as a fixed overlay without reflowing the rows', async () => {
    stubMatchMedia({ width: 360 })
    const fetch = bulkServer()
    await renderTasks(fetch)
    const drag = await main().findByRole('button', { name: 'Drag Pay rent' })
    const row = document.querySelector('#main [data-task="t1"]') as HTMLElement
    const list = row.closest('ul') as HTMLElement
    const before = {
      row: row.className,
      list: list.className,
      section: list.parentElement?.className,
    }
    stubRects((element) => {
      if (element.matches('[data-task="t1"]')) return rect(500, 300, 400, 60)
      if (element.matches('#main [data-drop-target="project-p1"]')) return rect(50, 300, 100, 40)
      if (element.matches('#main [data-drop-target="today"]')) return rect(50, 360, 100, 40)
      return undefined
    })
    mouseDown(drag, 500, 320)
    const region = await main().findByRole('region', { name: 'Move task to' })
    await settleDrag()

    expect(region).toHaveClass('fixed')
    expect(region).not.toContainElement(list)
    for (const layoutClass of before.row.split(' ')) expect(row).toHaveClass(layoutClass)
    expect(list.className).toBe(before.list)
    expect(list.parentElement?.className).toBe(before.section)
    expect(region.querySelectorAll('[data-drop-target]')).toHaveLength(3)
    expect(within(region).queryByRole('button')).toBeNull()
  })

  it('does nothing when the row is dropped away from a target', async () => {
    stubMatchMedia({ width: 1280 })
    const fetch = bulkServer()
    await renderTasks(fetch)
    const drag = await main().findByRole('button', { name: 'Drag Pay rent' })
    stubRects((element) => {
      if (element.matches('[data-task="t1"]')) return rect(500, 300, 400, 60)
      if (element.matches('#sidebar [data-drop-target="project-p1"]')) return rect(20, 300, 200, 40)
      return undefined
    })
    mouseDown(drag, 500, 320)
    fireEvent.mouseMove(document, { clientX: 700, clientY: 600 })
    fireEvent.mouseUp(document, { clientX: 700, clientY: 600 })
    await settleDrag()
    expect(bulkBody(fetch)).toBeUndefined()
  })
})

describe('the Move to menu', () => {
  it.each([
    ['Home', { action: 'move', taskIds: ['t1'], projectId: 'p1' }],
    ['Today', { action: 'setDueDate', taskIds: ['t1'], dueDate: today }],
  ])('sends the same change as a drag when choosing %s', async (item, body) => {
    stubMatchMedia({ width: 1280 })
    const user = userEvent.setup()
    const fetch = bulkServer()
    await renderTasks(fetch)
    await user.click(await main().findByRole('button', { name: 'Move Pay rent' }))
    expect(await screen.findByText('Move to')).toBeInTheDocument()
    await user.click(screen.getByRole('menuitem', { name: item }))
    await waitFor(() => expect(bulkBody(fetch)).toEqual(body))
  })
})
