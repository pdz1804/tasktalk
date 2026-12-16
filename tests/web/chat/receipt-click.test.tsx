import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createUIMessageStream, createUIMessageStreamResponse } from 'ai'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Task } from '../../../src/shared/tasks.ts'
import * as chat from '../../../src/web/features/chat/index.ts'
import * as tasksFeature from '../../../src/web/features/tasks/index.ts'
import { dialogBus } from '../../../src/web/lib/dialog-bus.ts'
import { highlightStore } from '../../../src/web/lib/highlight.ts'
import {
  fakeFetch,
  renderApp,
  signedIn,
  stubBrowserApis,
  stubMatchMedia,
} from '../foundation/helpers.tsx'
import { makeTask, projects } from '../tasks/fixtures.ts'

const SUMMARY = "Created 'Pay rent'"

beforeEach(() => stubBrowserApis())
afterEach(() => {
  highlightStore.clear()
  dialogBus.close()
  vi.unstubAllGlobals()
})

function answer(taskId: string): Response {
  return createUIMessageStreamResponse({
    stream: createUIMessageStream({
      execute: ({ writer }) => {
        writer.write({ type: 'start' })
        writer.write({ type: 'start-step' })
        writer.write({ type: 'tool-input-available', toolCallId: 'c', toolName: 'x', input: {} })
        writer.write({
          type: 'tool-output-available',
          toolCallId: 'c',
          output: { ok: true, receipt: { action: 'created', taskId, summary: SUMMARY } },
        })
      },
    }),
  })
}

/** Both features over a server that lists by view, status and search, as the real one does. */
async function setup({ width = 1280, path = '/inbox', task = makeTask(), gone = false } = {}) {
  stubMatchMedia({ width })
  let labels = [
    { id: 'l1', name: 'errand', createdAt: '2026-01-01', openCount: 0 },
    { id: 'l2', name: 'money', createdAt: '2026-01-01', openCount: 0 },
  ]
  const listed = (url: URL): Task[] => {
    const asked = url.searchParams
    const view = asked.get('view')
    const status = asked.get('status')
    const inView =
      (view === 'inbox' && task.projectId === 'inbox-id') ||
      (view === 'project' && task.projectId === asked.get('projectId')) ||
      (view === 'today' && task.dueDate !== null)
    const q = asked.get('q')?.toLowerCase()
    return inView &&
      (status === 'all' || task.status === status) &&
      (!q || task.title.toLowerCase().includes(q))
      ? [task]
      : []
  }
  const fetch = fakeFetch({
    'GET /api/me': signedIn(),
    'GET /api/chat/status': () => Response.json({ configured: true }),
    'POST /api/chat': () => answer(task.id),
    'GET /api/projects': () => Response.json(projects),
    'GET /api/labels': () => Response.json(labels),
    'DELETE /api/labels/l1': () => {
      labels = labels.filter((label) => label.id !== 'l1')
      return new Response(null, { status: 204 })
    },
    'DELETE /api/labels/l2': () => {
      labels = labels.filter((label) => label.id !== 'l2')
      return new Response(null, { status: 204 })
    },
    'GET /api/tasks/counts': () => Response.json({ inbox: 0, today: 0, upcoming: 0 }),
    'GET /api/tasks': ({ url }) => Response.json(listed(url)),
    'GET /api/tasks/t1': () =>
      gone
        ? Response.json({ error: { code: 'NOT_FOUND', message: 'No.' } }, { status: 404 })
        : Response.json(task),
  })
  const app = renderApp({
    features: { './features/chat/index.ts': chat, './features/tasks/index.ts': tasksFeature },
    fetch,
    path,
  })
  await screen.findByRole('main')
  return { ...app, user: userEvent.setup() }
}

const panel = () => screen.getByRole('complementary', { name: 'Chat' })
const row = () => screen.getByRole('main').querySelector('[data-task="t1"]')

/** Sends a message and waits for its receipt, then forgets the flash its arrival caused. */
async function receiptArrives(user: ReturnType<typeof userEvent.setup>) {
  const box = await within(panel()).findByRole('textbox', { name: 'Message' })
  await waitFor(() => expect(box).toBeEnabled())
  await user.type(box, 'add rent{Enter}')
  const card = await within(panel()).findByRole('button', { name: SUMMARY })
  act(() => highlightStore.clear())
  return card
}

const shown = () =>
  waitFor(() => expect(row()).toHaveAttribute('data-highlighted', 'true'), { timeout: 1500 })

describe('clicking a receipt', () => {
  it.each([
    [390, () => within(screen.getByRole('navigation', { name: 'Panels' }))],
    [800, () => within(screen.getByRole('banner'))],
  ])('leaves the chat slide-over at %s px, its arrival does not', async (width, opener) => {
    const { user } = await setup({ width })
    await user.click(opener().getByRole('button', { name: 'Chat' }))
    const card = await receiptArrives(user)
    expect(panel()).toHaveAttribute('data-open', 'true')

    await user.click(card)

    expect(panel()).toHaveAttribute('data-open', 'false')
    await shown()
    expect(document.body).not.toHaveFocus()
  })

  it('stays on a view that already shows the task', async () => {
    const task = makeTask({ dueDate: '2026-01-01' })
    const { user, router } = await setup({ path: '/today', task })
    await user.click(await receiptArrives(user))
    await shown()
    expect(router.state.location.pathname).toBe('/today')
  })

  it.each([
    ['an Inbox task from Today', '/today', {}, '/inbox'],
    ['a project task from the Inbox', '/inbox', { projectId: 'p1' }, '/projects/p1'],
    ['a completed task', '/inbox', { status: 'done' as const }, '/inbox'],
  ])('goes to %s', async (_, path, over, target) => {
    const { user, router } = await setup({ path, task: makeTask(over) })
    await user.click(await receiptArrives(user))
    await shown()
    expect(router.state.location.pathname).toBe(target)
  })

  it('clears a search that hides the task', async () => {
    const { user } = await setup()
    const search = await screen.findByRole('searchbox')
    await user.type(search, 'zzz')
    await screen.findByRole('heading', { name: 'No tasks match' })
    await user.click(await receiptArrives(user))
    await shown()
    expect(search).toHaveValue('')
  })

  it('says so when the task is gone', async () => {
    const { user, router } = await setup({ path: '/today', gone: true })
    await user.click(await receiptArrives(user))
    expect((await screen.findAllByText('Task not found')).length).toBeGreaterThan(0)
    expect(router.state.location.pathname).toBe('/today')
  })
})

describe('focus after a label is deleted from the sidebar', () => {
  it.each([
    ['errand', () => screen.getByRole('button', { name: 'Actions for label money' })],
    ['money', () => screen.getByRole('button', { name: 'Actions for label errand' })],
  ])('moves to the neighbour of %s', async (name, neighbour) => {
    const { user } = await setup()
    const trigger = await screen.findByRole('button', { name: `Actions for label ${name}` })
    await user.click(trigger)
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    await waitFor(() => expect(dialogBus.get()).not.toBeNull())
    const request = dialogBus.get()
    if (request?.kind !== 'confirm') throw new Error('no confirmation was asked for')
    // What the dialog does: run the action, then close.
    await act(async () => request.onConfirm())
    act(() => dialogBus.close())
    await waitFor(() => expect(trigger).not.toBeInTheDocument())
    await waitFor(() => expect(neighbour()).toHaveFocus())
  })
})
