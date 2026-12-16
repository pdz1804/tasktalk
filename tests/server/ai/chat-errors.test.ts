import { APICallError, simulateReadableStream } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  closeDatabase,
  createTestDatabase,
  createTestUser,
  type TestUser,
} from '../../helpers/db.ts'
import * as services from '../../../src/server/services/index.ts'
import { MODEL_ERROR_TEXT } from '../../../src/server/ai/index.ts'
import type { Database } from '../../../src/server/types.ts'
import {
  brokenStep,
  chatApp,
  chunkTypes,
  chunksOfType,
  modelOf,
  post,
  providing,
  readChunks,
  textStep,
  toolCallStep,
  userMessage,
} from './helpers.ts'

let database: Database
let a: TestUser
let logged: { message: string; error: unknown }[]

const KEY = 'sk-test-key-123'
const log = (message: string, error: unknown) => logged.push({ message, error })

beforeEach(() => {
  database = createTestDatabase()
  a = createTestUser(database)
  logged = []
})
afterEach(() => closeDatabase(database))

const send = (app: ReturnType<typeof chatApp>, text = 'hi') =>
  post(app, [userMessage(text)], { user: a.id })

/** The stream ended in exactly one error, with the fixed sentence and nothing of the failure. */
async function expectOneSafeError(response: Response) {
  expect(response.status).toBe(200)
  // The body is read once and parsed from the text. With Node 24.2.0, which is older than
  // `engines` allows, reading a clone first could end with the original's unread body cancelled
  // when the clone was garbage collected. It has not been seen on a supported version.
  const raw = await response.text()
  const chunks = await readChunks(new Response(raw))
  expect(chunksOfType(chunks, 'error')).toEqual([{ type: 'error', errorText: MODEL_ERROR_TEXT }])
  expect(raw).not.toContain(KEY)
  expect(raw).not.toMatch(/\bat .*\(.*:\d+:\d+\)/)
  expect(raw).not.toContain('node_modules')
  return chunks
}

describe('when the model fails', () => {
  it('turns a provider error into one safe error and logs it without the key', async () => {
    const failure = new APICallError({
      message: `Incorrect API key provided: ${KEY}`,
      url: 'https://api.example.test/v1/chat/completions',
      requestBodyValues: {},
      statusCode: 401,
      isRetryable: false,
    })
    const model = new MockLanguageModelV4({ doStream: () => Promise.reject(failure) })
    await expectOneSafeError(await send(chatApp(database, providing(model), { log })))

    expect(logged).toHaveLength(1)
    expect(logged[0]?.message).toBe('MODEL_ERROR')
    expect(logged[0]?.error).toMatchObject({ name: 'AI_APICallError', status: 401 })
    expect(JSON.stringify(logged)).not.toContain(KEY)
  })

  it('turns a provider that is rate limited and a broken answer into the same error', async () => {
    const limited = new MockLanguageModelV4({
      doStream: () =>
        Promise.reject(
          new APICallError({
            message: 'Rate limit reached',
            url: 'https://api.example.test',
            requestBodyValues: {},
            statusCode: 429,
            isRetryable: false,
          }),
        ),
    })
    await expectOneSafeError(await send(chatApp(database, providing(limited), { log })))

    const broken = new MockLanguageModelV4({
      doStream: async () => ({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] })
            controller.enqueue({ type: 'error', error: new Error(`boom with ${KEY}`) })
            controller.close()
          },
        }),
      }),
    })
    await expectOneSafeError(await send(chatApp(database, providing(broken), { log })))
  })

  it('stops a model that gives no answer in time and reports it as a failure', async () => {
    const silent = new MockLanguageModelV4({ doStream: () => new Promise(() => {}) })
    const chunks = await expectOneSafeError(
      await send(chatApp(database, providing(silent), { log, timeoutMs: 50 })),
    )
    expect(chunkTypes(chunks)).not.toContain('abort')
    expect(logged[0]?.message).toBe('MODEL_ERROR')
  })

  it('does not stop an answer that keeps coming, however long it takes in all', async () => {
    const steady = new MockLanguageModelV4({
      doStream: async () => ({
        stream: simulateReadableStream({
          chunks: [
            { type: 'stream-start' as const, warnings: [] },
            { type: 'text-start' as const, id: 't' },
            ...Array.from({ length: 12 }, () => ({
              type: 'text-delta' as const,
              id: 't',
              delta: 'word ',
            })),
            { type: 'text-end' as const, id: 't' },
            {
              type: 'finish' as const,
              finishReason: { unified: 'stop' as const, raw: 'stop' },
              usage: {
                inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
                outputTokens: { total: 1, text: 1, reasoning: 0 },
              },
            },
          ],
          chunkDelayInMs: 25,
        }),
      }),
    })
    // 12 chunks at 25 ms take about 300 ms, far more than the 120 ms of silence allowed.
    const response = await send(chatApp(database, providing(steady), { log, timeoutMs: 120 }))
    const chunks = await readChunks(response)
    expect(chunksOfType(chunks, 'error')).toEqual([])
    expect(chunksOfType(chunks, 'text-delta')).toHaveLength(12)
    expect(logged).toEqual([])
  })

  it('keeps the changes of earlier steps and their receipts when a later step fails', async () => {
    const model = modelOf(
      toolCallStep({ name: 'createTask', input: { title: 'Saved before the failure' } }),
      brokenStep(new Error('connection reset')),
    )
    const response = await send(chatApp(database, providing(model), { log }))
    const chunks = await expectOneSafeError(response)
    expect(chunksOfType(chunks, 'tool-output-available')[0]?.output).toMatchObject({
      ok: true,
      receipt: { action: 'created' },
    })
    expect(
      services.listTasks(database, a.id, { today: '2026-12-16' }).map((task) => task.title),
    ).toEqual(['Saved before the failure'])
  })

  it('answers the next message normally after a failure', async () => {
    const model = new MockLanguageModelV4({
      doStream: [brokenStep(new Error('down')), textStep('Back again.')],
    })
    const app = chatApp(database, providing(model), { log })
    await expectOneSafeError(await send(app))
    const second = await readChunks(await send(app))
    expect(chunkTypes(second)).toContain('text-delta')
    expect(chunkTypes(second)).not.toContain('error')
  })

  it('hides the message of a tool that throws, and says nothing of the database', async () => {
    const model = new MockLanguageModelV4({
      doStream: async () => {
        closeDatabase(database)
        return toolCallStep({ name: 'listTasks', input: {} })
      },
    })
    const response = await send(chatApp(database, providing(model), { log }))
    const raw = await response.text()
    expect(raw).not.toMatch(/not open|sqlite|database/i)
    expect(raw).toContain(MODEL_ERROR_TEXT)
    expect(logged.length).toBeGreaterThan(0)
  })

  it('is not an error when the browser closes the connection mid-answer', async () => {
    let modelSignal: AbortSignal | undefined
    const slow = new MockLanguageModelV4({
      doStream: async (options) => {
        modelSignal = options.abortSignal
        return {
          stream: simulateReadableStream({
            chunks: [
              { type: 'stream-start' as const, warnings: [] },
              { type: 'text-start' as const, id: 't' },
              ...Array.from({ length: 20 }, () => ({
                type: 'text-delta' as const,
                id: 't',
                delta: 'word ',
              })),
            ],
            chunkDelayInMs: 10,
          }),
        }
      },
    })
    const response = await send(chatApp(database, providing(slow), { log }))
    const reader = response.body?.getReader()
    await reader?.read()
    await reader?.cancel()
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(logged).toEqual([])
    expect(modelSignal?.aborted).toBe(true)
  })
})
