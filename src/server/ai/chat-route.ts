// The chat route: `GET /chat/status` and `POST /chat`, mounted by the app under `/api`.
//
// How a delete is approved (the browser side is built on exactly this; verified against ai 7.1.7):
//
// 1. The browser posts a JSON body with `messages` (the whole `useChat` list of UI messages) and
//    `today` (its local date, `YYYY-MM-DD`); other keys are ignored. `useChat` adds `id`,
//    `trigger` and `messageId` itself, and the date is added by the transport, which resolves
//    `body` for every request, the automatic one after an approval included:
//      new DefaultChatTransport({ api: '/api/chat', body: () => ({ today: localDate() }) })
//    The `api` default of that transport is `/api/chat`, the path this route is mounted at.
// 2. When the model calls `deleteTask`, the server does NOT run it. The stream carries
//    `tool-input-available` and then `tool-approval-request { approvalId, toolCallId, reason,
//    signature }`, and ends. `reason` reads `Delete '<title>'?`. In `useChat` the tool part of the
//    assistant message is then `type: 'tool-deleteTask'`, `state: 'approval-requested'`,
//    `input: { id }`, `approval: { id, requestReason, signature }`.
// 3. The person chooses. The browser calls `addToolApprovalResponse({ id: approval.id, approved })`
//    (`approved: true` for Delete, `false` for Keep; `reason?` is optional). The part becomes
//    `state: 'approval-responded'`. With `sendAutomaticallyWhen:
//    lastAssistantMessageIsCompleteWithApprovalResponses` (both exported by `ai`) the hook then
//    posts all messages again, and the server continues the SAME assistant message. Until the
//    person answers, nothing is posted, so nothing is deleted.
// 4. On that request the SDK checks the signature of the approval request (an HMAC made from the
//    session secret, so the browser cannot forge one), then runs the tool only for `approved:
//    true`; for `false` the model is told the call was denied and answers that it was kept. The
//    stream then holds `tool-output-available` (a receipt, or `{ ok: false, code }` when the task
//    has been deleted meanwhile) or `tool-output-denied`, and the model's closing text.
// 5. A reload loses the pending approval: the conversation is only in the tab. A forged or
//    unsigned approval makes the stream fail with the one readable error and deletes nothing.
//
// A `tool-input-error` part (the model sent arguments that fail the tool schema) is NOT the stream
// error: it is recoverable, the stream continues and the model may call again. Render it as a
// quiet note or not at all, never with "Try again". Only a stream `error` part is fatal.
//
// Errors: a refusal before streaming is the usual JSON error body (400, 413, 429, 503). A failure
// while streaming (provider down, wrong key, no output for 60 seconds, a broken answer) is one
// stream `error` part whose `errorText` is the fixed sentence `MODEL_ERROR_TEXT`: show it as it is,
// with "Try again". It never holds provider text, a key or a stack trace.

import { createHmac, randomUUID } from 'node:crypto'
import {
  InvalidToolInputError,
  NoSuchToolError,
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  validateUIMessages,
  type UIMessage,
  type UIMessageChunk,
} from 'ai'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import type { Config } from '../config.ts'
import { createErrorHandler } from '../lib/errors.ts'
import { createRateLimiter, type RateLimiter } from '../lib/rate-limit.ts'
import { AppError } from '../../shared/errors.ts'
import { dateSchema } from '../../shared/tasks.ts'
import type { Database } from '../types.ts'
import { createModelFactory } from './model.ts'
import type { GetModel } from './model-types.ts'
import { buildSystemPrompt } from './prompt.ts'
import { createChatTools, taskTitleForApproval } from './tools.ts'
import * as services from '../services/index.ts'

export const MAX_BODY_BYTES = 100 * 1024
export const MAX_REQUESTS_PER_MINUTE = 30
export const MAX_STEPS = 5
export const MODEL_TIMEOUT_MS = 60_000

/** The only text a model failure shows the person. */
/** Shown with a `tool-input-error` part: the stream goes on, the model may try again. */
export const TOOL_CALL_ERROR_TEXT = 'The assistant made a request that was not valid.'

export const MODEL_ERROR_TEXT = 'The assistant could not answer. Try again.'

/** What the browser posts. Other keys of the `useChat` body (such as `id`) are ignored. */
export const chatRequestSchema = z.object({
  messages: z.array(z.unknown()).min(1, 'Send at least one message.'),
  /** The browser's local date, so "tomorrow" means the same day on both sides. */
  today: dateSchema,
})

/** The Hono variables the route reads: `requireUser` sets `userId` before it runs. */
export interface ChatEnv {
  Variables: { userId: string }
}

export interface ChatRouteOptions {
  /** Defaults to the factory built from the config. */
  getModel?: GetModel
  /** Where failures are written; the person never sees them. */
  log?: (message: string, error: unknown) => void
  /** Replaced in tests. */
  now?: () => number
  /** Replaced in tests; the default is 60 seconds. */
  timeoutMs?: number
}

const logToConsole = (message: string, error: unknown) => console.error(message, error)

export function createChatRoutes(
  database: Database,
  config: Config,
  getModel: GetModel = createModelFactory(config),
  { log = logToConsole, now = Date.now, timeoutMs = MODEL_TIMEOUT_MS }: ChatRouteOptions = {},
) {
  const limiter: RateLimiter = createRateLimiter({
    limit: MAX_REQUESTS_PER_MINUTE,
    windowMs: 60_000,
    now,
  })
  // The approval requests are signed with a key derived from the session secret, so the browser
  // cannot make up an approval.
  const approvalSecret = createHmac('sha256', config.sessionSecret)
    .update('tasktalk chat approval')
    .digest('hex')

  const userIdOf = (get: (key: 'userId') => string | undefined): string => {
    const userId = get('userId')
    if (!userId) throw new AppError('UNAUTHENTICATED', 'Sign in to continue.')
    return userId
  }

  /** Writes the failure to the log without the key, and gives the person the fixed sentence. */
  const modelErrorText = (error: unknown): string => {
    log('MODEL_ERROR', describeFailure(error, config.ai.apiKey))
    return MODEL_ERROR_TEXT
  }

  /**
   * A tool call the model got wrong (bad arguments, an unknown tool) is not a failure of the
   * stream: the model sees the error and may try again. It is not logged as a model error and
   * does not carry the fatal sentence.
   */
  const streamErrorText = (error: unknown): string =>
    InvalidToolInputError.isInstance(error) || NoSuchToolError.isInstance(error)
      ? TOOL_CALL_ERROR_TEXT
      : modelErrorText(error)

  return new Hono<ChatEnv>()
    .onError(createErrorHandler(log))
    .get('/chat/status', (c) => {
      userIdOf(c.get.bind(c))
      return c.json({ configured: getModel() !== undefined })
    })
    .post(
      '/chat',
      bodyLimit({
        maxSize: MAX_BODY_BYTES,
        onError: (c) =>
          c.json(new AppError('PAYLOAD_TOO_LARGE', 'That message is too large.').toBody(), 413),
      }),
      async (c) => {
        const userId = userIdOf(c.get.bind(c))

        const hit = limiter.hit(userId)
        if (!hit.allowed) {
          c.header('Retry-After', String(Math.ceil(hit.retryAfterMs / 1000)))
          throw new AppError('RATE_LIMITED', 'Too many messages. Try again in a minute.')
        }

        const model = getModel()
        if (!model) {
          throw new AppError(
            'MODEL_NOT_CONFIGURED',
            'No AI model is configured. Set AI_API_KEY in .env and restart.',
          )
        }

        const body = await readBody(c.req.raw)
        const tools = createChatTools({ database, userId, today: body.today })
        const messages = await readMessages(body.messages, tools)

        const modelMessages = await convertToModelMessages(messages, { tools })
        const projectNames = services.listProjects(database, userId).map((project) => project.name)
        // A model that does not answer in time is stopped and reported as a failure, not as a
        // quiet end of the stream.
        const deadline = new AbortController()
        let timedOut = false
        let gone = false
        const stop = () => {
          timedOut = true
          deadline.abort()
        }
        let timer = setTimeout(stop, timeoutMs)
        c.req.raw.signal.addEventListener('abort', () => clearTimeout(timer), { once: true })

        const result = streamText({
          model,
          system: buildSystemPrompt({ today: body.today, projectNames }),
          messages: modelMessages,
          tools,
          stopWhen: isStepCount(MAX_STEPS),
          // Only a delete needs the person's answer. The question names the task; a task that is
          // already gone is asked about without a name and then reports "not found".
          toolApproval: {
            deleteTask: ({ id }) => {
              const title = taskTitleForApproval(database, userId, id)
              return {
                type: 'user-approval',
                reason: title === undefined ? 'Delete this task?' : `Delete '${title}'?`,
              }
            },
          },
          experimental_toolApprovalSecret: approvalSecret,
          abortSignal: AbortSignal.any([c.req.raw.signal, deadline.signal]),
          // The failure is logged once, by the stream's own error text below.
          onError: () => {},
        })

        const chunks = toUIMessageStream({
          stream: result.stream,
          tools,
          originalMessages: messages,
          generateMessageId: () => randomUUID(),
          onError: (error) => (gone ? MODEL_ERROR_TEXT : streamErrorText(error)),
        })
        const reported = reportFailures(chunks, {
          timedOut: () => timedOut,
          // A browser that closed the connection makes the SDK complain about a closed stream:
          // that is not a model failure, so it is neither logged nor kept running.
          onFailure: (error) => (gone ? MODEL_ERROR_TEXT : modelErrorText(error)),
          // The deadline is for silence: every chunk of an answer that is still coming starts it again.
          onActivity: () => {
            clearTimeout(timer)
            timer = setTimeout(stop, timeoutMs)
          },
          onEnd: () => clearTimeout(timer),
          onCancel: () => {
            gone = true
            deadline.abort()
          },
        })
        return createUIMessageStreamResponse({ stream: reported })
      },
    )
}

async function readBody(request: Request): Promise<z.infer<typeof chatRequestSchema>> {
  let json: unknown
  try {
    json = await request.json()
  } catch {
    throw new AppError('VALIDATION_ERROR', 'The request body must be JSON.')
  }
  const parsed = chatRequestSchema.safeParse(json)
  if (!parsed.success) {
    const fields: Record<string, string> = {}
    for (const issue of parsed.error.issues) fields[issue.path.join('.') || '_'] ??= issue.message
    throw new AppError('VALIDATION_ERROR', 'Some fields are not valid.', fields)
  }
  return parsed.data
}

/** Checks the UI messages against the tools, so a made-up tool part is refused before the model. */
async function readMessages(
  messages: unknown[],
  tools: ReturnType<typeof createChatTools>,
): Promise<UIMessage[]> {
  try {
    return await validateUIMessages({ messages, tools })
  } catch {
    throw new AppError('VALIDATION_ERROR', 'The messages are not valid.', {
      messages: 'Send the messages as the chat produced them.',
    })
  }
}

/** The parts of a failure that are safe and useful in a log line. */
function describeFailure(error: unknown, apiKey: string | undefined) {
  const name = error instanceof Error ? error.name : typeof error
  const status =
    typeof error === 'object' && error !== null && 'statusCode' in error
      ? (error as { statusCode: unknown }).statusCode
      : undefined
  let message = error instanceof Error ? error.message : String(error)
  if (apiKey) message = message.replaceAll(apiKey, '[key]')
  return { name, status, message }
}

interface FailureReporting {
  /** True once the deadline stopped the model. */
  timedOut: () => boolean
  /** Logs the failure and returns the text the person sees. */
  onFailure: (error: unknown) => string
  /** A chunk arrived, so the model is not silent. */
  onActivity: () => void
  onEnd: () => void
  /** The browser went away before the stream ended. */
  onCancel: () => void
}

/**
 * Makes every way a model can fail end the stream with one `error` part: a stream that breaks
 * while it is read (a dropped connection) and a stop by the deadline (the SDK ends that with a
 * quiet `abort` part). Without this a failure would reach the browser as a broken response, or
 * as a stream that just stops.
 */
function reportFailures(
  source: ReadableStream<UIMessageChunk>,
  { timedOut, onFailure, onActivity, onEnd, onCancel }: FailureReporting,
): ReadableStream<UIMessageChunk> {
  const reader = source.getReader()
  const failure = (error: unknown): UIMessageChunk => ({
    type: 'error',
    errorText: onFailure(error),
  })
  return new ReadableStream<UIMessageChunk>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read()
        if (!done) onActivity()
        if (done) {
          onEnd()
          controller.close()
        } else if (value.type === 'abort' && timedOut()) {
          controller.enqueue(failure(new Error('The model gave no answer in time.')))
        } else {
          controller.enqueue(value)
        }
      } catch (error) {
        onEnd()
        controller.enqueue(failure(error))
        controller.close()
      }
    },
    async cancel(reason) {
      onCancel()
      onEnd()
      await reader.cancel(reason)
    },
  })
}
