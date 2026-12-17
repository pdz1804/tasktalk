import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createUIMessageStream, createUIMessageStreamResponse } from 'ai'
import type { UIMessage, UIMessageStreamWriter } from 'ai'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as chat from '../../../src/web/features/chat/index.ts'
import { highlightStore } from '../../../src/web/lib/highlight.ts'
import * as query from '../../../src/web/lib/query.ts'
import { localDate } from '../../../src/shared/dates.ts'
import { expectNoViolations } from '../../helpers/axe.ts'
import {
  fakeFetch,
  renderApp,
  signedIn,
  stubBrowserApis,
  stubMatchMedia,
} from '../foundation/helpers.tsx'

const NO_MODEL = 'No AI model configured - set AI_API_KEY in .env'
const SERVER_ERROR = 'The assistant could not answer. Try again.'

interface ChatBody {
  today: string
  messages: { role: string; parts: { type: string; state?: string }[] }[]
}

type Script = (writer: UIMessageStreamWriter) => void | Promise<void>

/** The messages of the request being answered: the server continues the last one, as the real route does. */
let received: UIMessage[] = []

/** A real UI message stream, made by the SDK's own helpers. */
function streamed(script: Script): Response {
  return createUIMessageStreamResponse({
    stream: createUIMessageStream({
      originalMessages: received,
      execute: async ({ writer }) => {
        writer.write({ type: 'start' })
        writer.write({ type: 'start-step' })
        await script(writer)
      },
      onError: () => SERVER_ERROR,
    }),
  })
}

/**
 * The same stream over a connection that `drop` breaks: what was written arrives, then the body
 * fails the way a lost network does.
 */
function dropped(script: Script) {
  let drop = () => {}
  const lost = new Promise<void>((resolve) => (drop = resolve))
  const response = () => {
    const source = streamed(async (writer) => {
      await script(writer)
      await new Promise<never>(() => {})
    })
    const reader = source.body!.getReader()
    void lost.then(() => reader.cancel())
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const { value } = await reader.read()
        if (value) controller.enqueue(value)
        else controller.error(new TypeError('network error'))
      },
    })
    return new Response(body, { headers: source.headers })
  }
  return { response, drop: () => drop() }
}

/** The same stream, with nothing of it arriving before `release` is called. */
function held(script: Script) {
  let release = () => {}
  const released = new Promise<void>((resolve) => (release = resolve))
  const response = () => {
    const source = streamed(script)
    const reader = source.body!.getReader()
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        await released
        const { value } = await reader.read()
        if (value) controller.enqueue(value)
        else controller.close()
      },
    })
    return new Response(body, { headers: source.headers })
  }
  return { response, release: () => release() }
}

const say = (writer: UIMessageStreamWriter, text: string, id = 't1') => {
  writer.write({ type: 'text-start', id })
  writer.write({ type: 'text-delta', id, delta: text })
  writer.write({ type: 'text-end', id })
}

function toolResult(
  writer: UIMessageStreamWriter,
  toolCallId: string,
  toolName: string,
  input: unknown,
  output: unknown,
) {
  writer.write({ type: 'tool-input-available', toolCallId, toolName, input })
  writer.write({ type: 'tool-output-available', toolCallId, output })
}

const receipt = (action: string, taskId: string, summary: string) => ({
  ok: true,
  receipt: { action, taskId, summary },
})

const created = (writer: UIMessageStreamWriter) =>
  toolResult(
    writer,
    'call-1',
    'createTask',
    { title: 'Pay rent' },
    receipt('created', 'task-1', "Created 'Pay rent' - Fri - High"),
  )

const askDelete = (writer: UIMessageStreamWriter) => {
  writer.write({
    type: 'tool-input-available',
    toolCallId: 'call-9',
    toolName: 'deleteTask',
    input: { id: 'task-1' },
  })
  writer.write({
    type: 'tool-approval-request',
    approvalId: 'approval-1',
    toolCallId: 'call-9',
    reason: "Delete 'Pay rent'?",
  })
}

function setup({ configured = true, answers = [] as (() => Response)[], width = 1280 } = {}) {
  stubMatchMedia({ width })
  const bodies: ChatBody[] = []
  const fetch = fakeFetch({
    'GET /api/me': signedIn(),
    'GET /api/chat/status': () => Response.json({ configured }),
    'POST /api/chat': ({ body }) => {
      bodies.push(body as ChatBody)
      received = (body as { messages: UIMessage[] }).messages
      const next = answers.shift()
      if (!next) throw new Error('No answer was scripted for this request.')
      return next()
    },
  })
  const view = renderApp({ features: { './features/chat/index.ts': chat }, fetch })
  return { ...view, bodies, user: userEvent.setup() }
}

const input = () => screen.findByRole('textbox', { name: 'Message' })
const conversation = () => screen.getByRole('list', { name: 'Conversation' })
const updates = () => screen.getByRole('log', { name: 'Assistant updates' })

async function write(user: ReturnType<typeof userEvent.setup>, text: string) {
  const box = await input()
  await waitFor(() => expect(box).toBeEnabled())
  await user.type(box, `${text}{Enter}`)
}

beforeEach(() => {
  stubBrowserApis()
})
afterEach(() => {
  highlightStore.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('chat panel without a model', () => {
  it('says so and disables the input', async () => {
    const { container } = setup({ configured: false })
    expect(await screen.findByText(NO_MODEL)).toBeInTheDocument()
    expect(await input()).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    await expectNoViolations(container)
  })
})

describe('chat panel with a model', () => {
  it('fills the box with an example and focuses it, without sending', async () => {
    const { user, bodies, container } = setup({
      answers: [() => streamed((writer) => say(writer, 'Nothing is due.'))],
    })
    const example = await screen.findByRole('button', { name: 'What is due this week?' })
    await expectNoViolations(container)
    await user.click(example)
    const box = await input()
    expect(box).toHaveValue('What is due this week?')
    expect(box).toHaveFocus()
    expect(bodies).toHaveLength(0)
    expect(screen.queryByRole('list', { name: 'Conversation' })).not.toBeInTheDocument()
    expect(updates()).toBeEmptyDOMElement()

    await user.keyboard('{Enter}')
    expect(await within(conversation()).findByText('Nothing is due.')).toBeInTheDocument()
    expect(bodies[0]?.today).toBe(localDate())
  })

  it('shows that it is thinking until the answer has its first word', async () => {
    let speak = () => {}
    const held = new Promise<void>((resolve) => (speak = resolve))
    const { user } = setup({
      answers: [
        () =>
          streamed(async (writer) => {
            await held
            say(writer, 'Here.')
          }),
      ],
    })
    await write(user, 'hello')
    await screen.findByRole('button', { name: 'Stop' })
    // The request has been answered with a stream that has no words yet.
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(within(conversation()).getByText('Thinking…')).toBeInTheDocument()
    expect(within(conversation()).getAllByText('Assistant:')).toHaveLength(1)
    const row = within(conversation()).getByText('Thinking…').closest('li')
    await act(async () => speak())
    // The answer takes over the row, so it does not fade in a second time.
    expect((await within(conversation()).findByText('Here.')).closest('li')).toBe(row)
    expect(screen.queryByText('Thinking…')).not.toBeInTheDocument()
  })

  it('keeps Shift+Enter as a new line and ignores an empty message', async () => {
    const { user, bodies } = setup({ answers: [() => streamed((writer) => say(writer, 'Ok.'))] })
    const box = await input()
    await waitFor(() => expect(box).toBeEnabled())
    await user.type(box, '{Enter}')
    await user.type(box, 'one{Shift>}{Enter}{/Shift}two')
    expect(box).toHaveValue('one\ntwo')
    expect(bodies).toHaveLength(0)
    await user.type(box, '{Enter}')
    await waitFor(() => expect(bodies).toHaveLength(1))
    expect(box).toHaveValue('')
  })

  it('shows text as it arrives, announces it, and can be stopped', async () => {
    let finish = () => {}
    const held = new Promise<void>((resolve) => (finish = resolve))
    const { user, container } = setup({
      answers: [
        () =>
          streamed(async (writer) => {
            writer.write({ type: 'text-start', id: 't1' })
            writer.write({ type: 'text-delta', id: 't1', delta: 'First sentence. And th' })
            await held
          }),
      ],
    })
    await write(user, 'hello')
    expect(await within(conversation()).findByText('First sentence. And th')).toBeInTheDocument()
    expect(updates()).toHaveAttribute('aria-live', 'polite')
    expect(updates()).toHaveTextContent('First sentence.')
    expect(updates()).not.toHaveTextContent('And th')
    expect(container.querySelector('[data-caret]')).toBeInTheDocument()
    await expectNoViolations(container)
    await user.click(screen.getByRole('button', { name: 'Stop' }))
    expect(await screen.findByRole('button', { name: 'Send' })).toBeInTheDocument()
    expect(container.querySelector('[data-caret]')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await act(async () => finish())
  })

  it('keeps the draft and posts nothing on "Stop", then focuses the box', async () => {
    const invalidate = vi.spyOn(query, 'invalidateAll')
    const { user, bodies, queryClient } = setup({
      answers: [() => streamed(async () => new Promise<never>(() => {}))],
    })
    await write(user, 'hello')
    const stop = await screen.findByRole('button', { name: 'Stop' })
    await user.type(await input(), 'half a thought')
    await user.click(stop)
    const send = await screen.findByRole('button', { name: 'Send' })
    // A reused node would become a submit button in the middle of the click.
    expect(send).not.toBe(stop)
    expect(await input()).toHaveValue('half a thought')
    expect(await input()).toHaveFocus()
    expect(bodies).toHaveLength(1)
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith(queryClient))
  })

  it('sends nothing on Enter while an answer is arriving', async () => {
    const { user, bodies } = setup({
      answers: [() => streamed(async () => new Promise<never>(() => {}))],
    })
    await write(user, 'hello')
    await screen.findByRole('button', { name: 'Stop' })
    await user.type(await input(), 'next{Enter}')
    expect(await input()).toHaveValue('next')
    expect(bodies).toHaveLength(1)
  })

  it('leaves Enter to an input method that is composing', async () => {
    const { user, bodies } = setup({ answers: [() => streamed((writer) => say(writer, 'Ok.'))] })
    const box = await input()
    await waitFor(() => expect(box).toBeEnabled())
    await user.type(box, 'xin chao')
    fireEvent.keyDown(box, { key: 'Enter', isComposing: true })
    expect(box).toHaveValue('xin chao')
    expect(bodies).toHaveLength(0)
  })

  it('turns every tool call into a card', async () => {
    const { user, container } = setup({
      answers: [
        () =>
          streamed((writer) => {
            toolResult(writer, 'a', 'listTasks', {}, { ok: true, tasks: [{}, {}] })
            toolResult(writer, 'b', 'listProjects', {}, { ok: true, projects: [{}] })
            toolResult(
              writer,
              'c',
              'completeTask',
              { id: 'x' },
              { ok: false, code: 'NOT_FOUND', message: 'That task was not found.' },
            )
            writer.write({
              type: 'tool-input-error',
              toolCallId: 'd',
              toolName: 'updateTask',
              input: { id: '' },
              errorText: 'The assistant made a request that was not valid.',
            })
          }),
      ],
    })
    await write(user, 'go')
    const list = await screen.findByRole('list', { name: 'Conversation' })
    expect(await within(list).findByText('Looked up 2 tasks')).toBeInTheDocument()
    expect(within(list).getByText('Looked up 1 project')).toBeInTheDocument()
    expect(within(list).getByText('Could not find that task')).toBeInTheDocument()
    expect(updates()).toHaveTextContent('Could not find that task')
    expect(updates()).toHaveTextContent('The assistant made a request that was not valid.')
    expect(
      within(list).getByText('The assistant made a request that was not valid.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    await expectNoViolations(container)
  })

  it('refreshes the lists on a receipt and highlights its task on a click', async () => {
    const invalidate = vi.spyOn(query, 'invalidateAll')
    const { user, queryClient } = setup({
      answers: [() => streamed(created), () => streamed((writer) => say(writer, 'Sure.'))],
    })
    await write(user, 'add rent')
    const card = await screen.findByRole('button', { name: "Created 'Pay rent' - Fri - High" })
    expect(updates()).toHaveTextContent("Created 'Pay rent' - Fri - High")
    expect(invalidate).toHaveBeenCalledExactlyOnceWith(queryClient)
    expect(highlightStore.get()).toBe('task-1')
    highlightStore.clear()
    await user.click(card)
    expect(highlightStore.get()).toBe('task-1')

    await write(user, 'thanks')
    await within(conversation()).findByText('Sure.')
    expect(invalidate).toHaveBeenCalledTimes(1)
  })

  it('refreshes again in a new chat that numbers its calls the same way', async () => {
    const { user } = setup({
      answers: [
        () => streamed(created),
        () =>
          Response.json(
            { error: { code: 'PAYLOAD_TOO_LARGE', message: 'That message is too large.' } },
            { status: 413 },
          ),
        () => streamed(created),
      ],
    })
    await write(user, 'add rent')
    await screen.findByRole('button', { name: /Created 'Pay rent'/ })
    await write(user, 'more')
    await user.click(await screen.findByRole('button', { name: 'Start a new chat' }))
    highlightStore.clear()
    await write(user, 'add rent')
    await screen.findByRole('button', { name: /Created 'Pay rent'/ })
    expect(highlightStore.get()).toBe('task-1')
  })

  it('names the missing project, not the task, when a move fails', async () => {
    const { user } = setup({
      answers: [
        () =>
          streamed((writer) =>
            toolResult(
              writer,
              'a',
              'updateTask',
              { id: 'x', projectId: 'gone' },
              { ok: false, code: 'NOT_FOUND', message: 'That project was not found.' },
            ),
          ),
      ],
    })
    await write(user, 'move it')
    const list = await screen.findByRole('list', { name: 'Conversation' })
    expect(await within(list).findByText('Could not update the task')).toBeInTheDocument()
    expect(within(list).getByText('That project was not found.')).toBeInTheDocument()
  })
  it('does not offer the receipt of a deleted task as a link', async () => {
    const { user } = setup({
      answers: [
        () =>
          streamed((writer) => {
            created(writer)
            toolResult(
              writer,
              'call-2',
              'deleteTask',
              { id: 'task-1' },
              receipt('deleted', 'task-1', "Deleted 'Pay rent'"),
            )
          }),
      ],
    })
    await write(user, 'go')
    const list = await screen.findByRole('list', { name: 'Conversation' })
    expect(await within(list).findByText("Deleted 'Pay rent'")).toBeInTheDocument()
    expect(within(list).queryByRole('button')).not.toBeInTheDocument()
  })
})

describe('deleting by chat', () => {
  it('asks first, sends nothing until the choice, then deletes', async () => {
    const { user, bodies, container } = setup({
      answers: [
        () => streamed(askDelete),
        () =>
          streamed((writer) => {
            writer.write({
              type: 'tool-output-available',
              toolCallId: 'call-9',
              output: receipt('deleted', 'task-1', "Deleted 'Pay rent'"),
            })
          }),
      ],
    })
    await write(user, 'delete rent')
    expect(await screen.findByRole('group', { name: "Delete 'Pay rent'?" })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: "Delete 'Pay rent'?" })).toHaveFocus()
    expect(updates()).toHaveTextContent("Delete 'Pay rent'?")
    expect(await input()).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    expect(bodies).toHaveLength(1)
    await expectNoViolations(container)

    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(await within(conversation()).findByText("Deleted 'Pay rent'")).toBeInTheDocument()
    expect(bodies).toHaveLength(2)
    expect(bodies[1]?.today).toBe(localDate())
    expect(bodies[1]?.messages.at(-1)?.parts).toContainEqual(
      expect.objectContaining({
        state: 'approval-responded',
        approval: expect.objectContaining({ approved: true }),
      }),
    )
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Message' })).toBeEnabled())
  })

  it('does not take focus from somewhere else on the page', async () => {
    let ask = () => {}
    const held = new Promise<void>((resolve) => (ask = resolve))
    const { user } = setup({
      answers: [
        () =>
          streamed(async (writer) => {
            await held
            askDelete(writer)
          }),
      ],
    })
    await write(user, 'delete rent')
    const elsewhere = screen.getByRole('button', { name: /su@example.com/ })
    elsewhere.focus()
    await act(async () => ask())
    await screen.findByRole('button', { name: 'Keep' })
    expect(elsewhere).toHaveFocus()
  })

  it('does not let a key meant for the message box answer the question', async () => {
    let ask = () => {}
    const held = new Promise<void>((resolve) => (ask = resolve))
    const { user, bodies } = setup({
      answers: [
        () => streamed((writer) => say(writer, 'Hi.')),
        () =>
          streamed(async (writer) => {
            await held
            askDelete(writer)
          }),
      ],
    })
    await write(user, 'hello')
    await write(user, 'delete rent')
    await screen.findByRole('button', { name: 'Stop' })
    await user.type(await input(), 'and then')
    await act(async () => ask())
    const question = await screen.findByRole('group', { name: "Delete 'Pay rent'?" })
    await waitFor(() => expect(question).toHaveFocus())
    await user.keyboard(' ')
    await user.keyboard('{Enter}')
    expect(bodies).toHaveLength(2)
    expect(screen.queryByText("Kept 'Pay rent'")).not.toBeInTheDocument()
    await user.tab()
    expect(screen.getByRole('button', { name: 'Keep' })).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: 'Delete' })).toHaveFocus()
  })

  it('offers no replay when an approved delete may have run unseen', async () => {
    const broken = dropped(() => {})
    const { user, bodies } = setup({ answers: [() => streamed(askDelete), broken.response] })
    await write(user, 'delete rent')
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(bodies).toHaveLength(2))
    await act(async () => broken.drop())
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Some changes may already be saved. Check your list, then write again.',
    )
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    expect(within(conversation()).getByText('May already be deleted')).toBeInTheDocument()
    expect(within(conversation()).queryByText('Waiting to delete')).not.toBeInTheDocument()
  })

  it('offers no replay when the reply to an approved delete never arrived', async () => {
    const { user, bodies } = setup({
      answers: [
        () => streamed(askDelete),
        () => {
          throw new TypeError('Failed to fetch')
        },
      ],
    })
    await write(user, 'delete rent')
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Some changes may already be saved.')
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    expect(within(conversation()).getByText('May already be deleted')).toBeInTheDocument()
    expect(bodies).toHaveLength(2)
  })

  it('does not say a delete may have run when its approval was never sent', async () => {
    const { user, bodies } = setup({
      answers: [
        () =>
          streamed(async (writer) => {
            askDelete(writer)
            await new Promise<never>(() => {})
          }),
        () => streamed((writer) => say(writer, 'Fine.')),
      ],
    })
    await write(user, 'delete rent')
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    await user.click(screen.getByRole('button', { name: 'Stop' }))
    await screen.findByRole('button', { name: 'Send' })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText('May already be deleted')).not.toBeInTheDocument()
    expect(bodies).toHaveLength(1)
    await write(user, 'next')
    await within(conversation()).findByText('Fine.')
    expect(screen.queryByText(/This answer broke off/)).not.toBeInTheDocument()
  })

  it('says what an answered delete is waiting for when it could not be sent', async () => {
    const { user } = setup({
      answers: [
        () => streamed(askDelete),
        () =>
          Response.json(
            { error: { code: 'RATE_LIMITED', message: 'Too many messages.' } },
            { status: 429 },
          ),
        () => streamed((writer) => say(writer, 'Fine.')),
      ],
    })
    await write(user, 'delete rent')
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    await screen.findByRole('alert')
    expect(within(conversation()).getByText('Waiting to delete')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    await write(user, 'never mind')
    await within(conversation()).findByText('never mind')
    expect(within(conversation()).queryByText(/This answer broke off/)).not.toBeInTheDocument()
  })

  it('keeps the task on "Keep"', async () => {
    const { user, bodies } = setup({
      answers: [
        () => streamed(askDelete),
        () =>
          streamed((writer) => {
            writer.write({ type: 'tool-output-denied', toolCallId: 'call-9' })
            say(writer, 'Kept it.')
          }),
      ],
    })
    await write(user, 'delete rent')
    await user.click(await screen.findByRole('button', { name: 'Keep' }))
    expect(await within(conversation()).findByText("Kept 'Pay rent'")).toBeInTheDocument()
    expect(bodies[1]?.messages.at(-1)?.parts).toContainEqual(
      expect.objectContaining({ approval: expect.objectContaining({ approved: false }) }),
    )
  })
})

describe('a failed answer', () => {
  it('shows one readable message, keeps the receipts and continues on "Try again"', async () => {
    const { user, bodies, container } = setup({
      answers: [
        () =>
          streamed((writer) => {
            created(writer)
            writer.write({ type: 'error', errorText: SERVER_ERROR })
          }),
        () => streamed((writer) => say(writer, 'All done.')),
      ],
    })
    await write(user, 'add rent')
    expect(await screen.findByRole('alert')).toHaveTextContent(SERVER_ERROR)
    expect(screen.getByRole('button', { name: /Created 'Pay rent'/ })).toBeInTheDocument()
    await expectNoViolations(container)

    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await within(conversation()).findByText('All done.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Created 'Pay rent'/ })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(bodies[1]?.messages.map((message) => message.role)).toEqual(['user', 'assistant'])
  })

  it('shows that it is thinking while a kept answer is being continued', async () => {
    const next = held((writer) => say(writer, 'All done.'))
    const { user } = setup({
      answers: [
        () =>
          streamed((writer) => {
            created(writer)
            writer.write({ type: 'error', errorText: SERVER_ERROR })
          }),
        next.response,
      ],
    })
    await write(user, 'add rent')
    await user.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(within(conversation()).getByText('Thinking…')).toBeInTheDocument()
    expect(within(conversation()).getAllByText('Assistant:')).toHaveLength(1)
    await act(async () => next.release())
    await within(conversation()).findByText('All done.')
    expect(screen.queryByText('Thinking…')).not.toBeInTheDocument()
  })

  it('shows one caret, on the new text, while a kept answer is being continued', async () => {
    const next = held(async (writer) => {
      writer.write({ type: 'text-start', id: 't2' })
      writer.write({ type: 'text-delta', id: 't2', delta: 'Second answer ' })
      await new Promise<never>(() => {})
    })
    const { user, container } = setup({
      answers: [
        () =>
          streamed((writer) => {
            created(writer)
            writer.write({ type: 'text-start', id: 't1' })
            writer.write({ type: 'text-delta', id: 't1', delta: 'Partial words ' })
            writer.write({ type: 'error', errorText: SERVER_ERROR })
          }),
        next.response,
      ],
    })
    await write(user, 'add rent')
    await user.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(within(conversation()).getByText('Thinking…')).toBeInTheDocument()
    expect(container.querySelector('[data-caret]')).not.toBeInTheDocument()
    await act(async () => next.release())
    await within(conversation()).findByText('Second answer')
    expect(container.querySelectorAll('[data-caret]')).toHaveLength(1)
  })

  it('asks again from the question when nothing was done, after a refusal too', async () => {
    const { user, bodies } = setup({
      answers: [
        () =>
          Response.json(
            { error: { code: 'RATE_LIMITED', message: 'Too many messages. Try again soon.' } },
            { status: 429 },
          ),
        () =>
          streamed((writer) => {
            say(writer, 'Half an ans')
            writer.write({ type: 'error', errorText: SERVER_ERROR })
          }),
        () => streamed((writer) => say(writer, 'A whole answer.')),
      ],
    })
    await write(user, 'hello')
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many messages. Try again soon.')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await within(conversation()).findByText('Half an ans')).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await within(conversation()).findByText('A whole answer.')).toBeInTheDocument()
    expect(screen.queryByText('Half an ans')).not.toBeInTheDocument()
    expect(bodies[2]?.messages.map((message) => message.role)).toEqual(['user'])
  })

  it('offers no replay when a change may have been saved unseen', async () => {
    const invalidate = vi.spyOn(query, 'invalidateAll')
    const broken = dropped((writer) => {
      writer.write({
        type: 'tool-input-available',
        toolCallId: 'call-1',
        toolName: 'createTask',
        input: { title: 'Pay rent' },
      })
    })
    const { user, bodies, queryClient } = setup({
      answers: [broken.response, () => streamed((writer) => say(writer, 'Fine.'))],
    })
    await write(user, 'add rent')
    await screen.findByText('Working…')
    await act(async () => broken.drop())
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Some changes may already be saved. Check your list, then write again.',
    )
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    expect(invalidate).toHaveBeenCalledWith(queryClient)
    expect(bodies).toHaveLength(1)
    await write(user, 'next')
    await waitFor(() => expect(bodies).toHaveLength(2))
    expect(bodies[1]?.messages.map((message) => message.role)).toEqual([
      'user',
      'assistant',
      'user',
    ])
  })

  it.each([
    ['createTask', { title: 'Pay rent' }],
    ['completeTask', { id: 'task-1' }],
  ])('says after "Stop" that %s may have run, and keeps a note of it', async (toolName, args) => {
    const { user, bodies } = setup({
      answers: [
        () =>
          streamed(async (writer) => {
            writer.write({
              type: 'tool-input-available',
              toolCallId: 'call-1',
              toolName,
              input: args,
            })
            await new Promise<never>(() => {})
          }),
        () => streamed((writer) => say(writer, 'Fine.')),
      ],
    })
    await write(user, 'go')
    await screen.findByText('Working…')
    await user.click(screen.getByRole('button', { name: 'Stop' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Some changes may already be saved. Check your list, then write again.',
    )
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()

    await write(user, 'next')
    await within(conversation()).findByText('Fine.')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(bodies[1]?.messages.map((message) => message.role)).toEqual([
      'user',
      'assistant',
      'user',
    ])
    expect(bodies[1]?.messages[1]?.parts).toContainEqual(
      expect.objectContaining({
        type: 'text',
        text: 'This answer broke off; some changes may already be saved.',
      }),
    )
  })

  it('says after "Stop" that an approved delete may have run', async () => {
    const { user, bodies } = setup({
      answers: [
        () => streamed(askDelete),
        () => streamed(async () => new Promise<never>(() => {})),
        () => streamed((writer) => say(writer, 'Fine.')),
      ],
    })
    await write(user, 'delete rent')
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    await user.click(await screen.findByRole('button', { name: 'Stop' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Some changes may already be saved.')
    expect(within(conversation()).getByText('May already be deleted')).toBeInTheDocument()
    expect(bodies).toHaveLength(2)
    await write(user, 'next')
    await within(conversation()).findByText('Fine.')
    expect(
      within(conversation()).getByText('This answer broke off; some changes may already be saved.'),
    ).toBeInTheDocument()
  })

  it('has its own sentence, and a retry, for a connection lost mid-answer', async () => {
    const broken = dropped((writer) => {
      writer.write({ type: 'text-start', id: 't1' })
      writer.write({ type: 'text-delta', id: 't1', delta: 'Let me' })
    })
    const { user } = setup({ answers: [broken.response] })
    await write(user, 'hello')
    await within(await screen.findByRole('list', { name: 'Conversation' })).findByText('Let me')
    await act(async () => broken.drop())
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The connection was lost before the answer finished.',
    )
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('leaves a call without a result out of the next request', async () => {
    const { user, bodies } = setup({
      answers: [
        () =>
          streamed((writer) => {
            created(writer)
            writer.write({
              type: 'tool-input-available',
              toolCallId: 'call-2',
              toolName: 'completeTask',
              input: { id: 'task-1' },
            })
            writer.write({ type: 'error', errorText: SERVER_ERROR })
          }),
        () => streamed((writer) => say(writer, 'Fine.')),
      ],
    })
    await write(user, 'go')
    expect(await screen.findByText('Not finished')).toBeInTheDocument()
    await write(user, 'next')
    await within(conversation()).findByText('Fine.')
    const sent = bodies[1]?.messages[1]?.parts.filter((part) => part.type.startsWith('tool-'))
    expect(sent?.map((part) => part.type)).toEqual(['tool-createTask'])
  })

  it('offers a new chat when the conversation is too long to send', async () => {
    const { user } = setup({
      answers: [
        () =>
          Response.json(
            { error: { code: 'PAYLOAD_TOO_LARGE', message: 'That message is too large.' } },
            { status: 413 },
          ),
      ],
    })
    await write(user, 'hello')
    await user.click(await screen.findByRole('button', { name: 'Start a new chat' }))
    expect(screen.queryByRole('list', { name: 'Conversation' })).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('scrolls down to the message and its button', async () => {
    // jsdom has no layout: the list is taller once the error is in it.
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
      return this.querySelector('[role="alert"]') ? 500 : 100
    })
    let fail = () => {}
    const held = new Promise<void>((resolve) => (fail = resolve))
    const { user } = setup({
      answers: [
        () =>
          streamed(async (writer) => {
            say(writer, 'Looking.')
            await held
            writer.write({ type: 'error', errorText: SERVER_ERROR })
          }),
      ],
    })
    await write(user, 'hello')
    await within(await screen.findByRole('list', { name: 'Conversation' })).findByText('Looking.')
    const list = screen.getByRole('region', { name: 'Messages' })
    expect(list.scrollTop).toBe(100)
    // Only the status changes now, not the messages.
    await act(async () => fail())
    await screen.findByRole('alert')
    await waitFor(() => expect(list.scrollTop).toBe(500))
  })

  it('has a sentence of its own when the server cannot be reached', async () => {
    const { user } = setup({
      answers: [
        () => {
          throw new TypeError('Failed to fetch')
        },
      ],
    })
    await write(user, 'hello')
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server.')
  })
})

describe('the chat slot of the shell', () => {
  it('slides over on a tablet', async () => {
    const { user, container } = setup({ width: 800 })
    const toggle = await screen.findByRole('button', { name: 'Chat', expanded: false })
    await user.click(toggle)
    expect(container.querySelector('#chat')).toHaveAttribute('data-open', 'true')
    expect(await input()).toBeInTheDocument()
  })

  it('opens from the bottom bar on a phone', async () => {
    const { user, container } = setup({ width: 360 })
    const bar = await screen.findByRole('navigation', { name: 'Panels' })
    await user.click(within(bar).getByRole('button', { name: 'Chat' }))
    expect(container.querySelector('#chat')).toHaveAttribute('data-open', 'true')
    expect(await input()).toBeInTheDocument()
  })
})
