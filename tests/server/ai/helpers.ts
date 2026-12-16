import {
  readUIMessageStream,
  simulateReadableStream,
  type UIMessage,
  type UIMessageChunk,
} from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { Hono } from 'hono'
import { loadConfig, type Config } from '../../../src/server/config.ts'
import {
  createChatRoutes,
  type ChatEnv,
  type ChatRouteOptions,
} from '../../../src/server/ai/index.ts'
import type { ChatModel, GetModel } from '../../../src/server/ai/index.ts'
import type { Database } from '../../../src/server/types.ts'

export const TODAY = '2026-12-16'

/** A configuration with a key set, so the chat is "on"; the model itself is injected. */
export function testConfig(env: Record<string, string> = {}): Config {
  return loadConfig(
    { NODE_ENV: 'test', SESSION_SECRET: 'x'.repeat(40), AI_API_KEY: 'sk-test-key-123', ...env },
    { warn: () => {} },
  )
}

/**
 * The chat routes on a bare app. `requireUser` is a stub that trusts the `x-user` header, the way
 * the real one trusts the session cookie.
 */
export function chatApp(
  database: Database,
  getModel: GetModel | undefined,
  options: ChatRouteOptions & { config?: Config } = {},
) {
  const { config = testConfig(), ...routeOptions } = options
  const app = new Hono<ChatEnv>()
  app.use('/api/*', async (c, next) => {
    const user = c.req.header('x-user')
    if (user) c.set('userId', user)
    await next()
  })
  app.route(
    '/api',
    createChatRoutes(database, config, getModel, { log: () => {}, ...routeOptions }),
  )
  return app
}

export type ChatApp = ReturnType<typeof chatApp>

export const userMessage = (text: string, id = `user-${text.length}`): UIMessage => ({
  id,
  role: 'user',
  parts: [{ type: 'text', text }],
})

export interface PostOptions {
  user?: string | null
  today?: string
  body?: unknown
  headers?: Record<string, string>
}

export function post(app: ChatApp, messages: UIMessage[], options: PostOptions = {}) {
  const { user = 'user-a', today = TODAY, headers = {} } = options
  const body = options.body ?? { messages, today }
  return app.request('/api/chat', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(user ? { 'x-user': user } : {}),
      ...headers,
    },
    body: JSON.stringify(body),
  })
}

/** The chunks of a UI message stream response, in order. */
export async function readChunks(response: Response): Promise<UIMessageChunk[]> {
  const text = await response.text()
  return text
    .split('\n\n')
    .map((block) => block.trim())
    .filter((block) => block.startsWith('data: ') && block !== 'data: [DONE]')
    .map((block) => JSON.parse(block.slice('data: '.length)) as UIMessageChunk)
}

/** The assistant message the browser would hold after the chunks, as `useChat` builds it. */
export async function assistantMessage(
  chunks: UIMessageChunk[],
  previous?: UIMessage,
): Promise<UIMessage> {
  let last: UIMessage | undefined
  const stream = simulateReadableStream({ chunks, initialDelayInMs: null, chunkDelayInMs: null })
  for await (const message of readUIMessageStream({
    stream,
    ...(previous ? { message: previous } : {}),
  })) {
    last = message
  }
  if (!last) throw new Error('The stream held no message.')
  return last
}

export const chunkTypes = (chunks: UIMessageChunk[]): string[] => chunks.map((chunk) => chunk.type)

export function chunksOfType<T extends UIMessageChunk['type']>(
  chunks: UIMessageChunk[],
  type: T,
): Extract<UIMessageChunk, { type: T }>[] {
  return chunks.filter(
    (chunk): chunk is Extract<UIMessageChunk, { type: T }> => chunk.type === type,
  )
}

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
}

type StreamResult = Awaited<ReturnType<ChatModel['doStream']>>
type StreamPart = StreamResult['stream'] extends ReadableStream<infer P> ? P : never

const streamOf = (chunks: StreamPart[]): StreamResult => ({
  stream: simulateReadableStream({ chunks }),
})

/** A model step that calls the given tools. */
export function toolCallStep(...calls: { name: string; input: unknown; id?: string }[]) {
  return streamOf([
    { type: 'stream-start', warnings: [] },
    ...calls.map((call, index): StreamPart => ({
      type: 'tool-call',
      toolCallId: call.id ?? `call-${index + 1}`,
      toolName: call.name,
      input: JSON.stringify(call.input),
    })),
    { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool-calls' }, usage },
  ])
}

/** A model step that only answers with text. */
export function textStep(text: string) {
  return streamOf([
    { type: 'stream-start', warnings: [] },
    { type: 'text-start', id: 't' },
    { type: 'text-delta', id: 't', delta: text },
    { type: 'text-end', id: 't' },
    { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage },
  ])
}

/** A model that plays the steps in order, one per model call. */
export function modelOf(...steps: StreamResult[]) {
  return new MockLanguageModelV4({ doStream: steps })
}

export const providing =
  (model: ChatModel): GetModel =>
  () =>
    model

/** The first user message after the system prompt, as the model got it, for the last call. */
export function promptOf(model: MockLanguageModelV4, call = 0) {
  const calls = model.doStreamCalls
  const options = calls[call]
  if (!options) throw new Error(`The model was called ${calls.length} times, not ${call + 1}.`)
  return options.prompt
}

/** A model step whose stream breaks as soon as it is read, as a dropped connection does. */
export function brokenStep(error: Error): StreamResult {
  return { stream: new ReadableStream({ pull: (controller) => controller.error(error) }) }
}
