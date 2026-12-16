import { simulateReadableStream } from 'ai'
import { mockScripts, parseScriptMarker } from './mock-scripts.ts'
import type { ChatModel } from './model-types.ts'

// The scripted model of the end-to-end and screenshot runs. It exists so the whole chat path can
// be tried with no key and no network. `getModel` hands it out only when the configuration says
// `AI_PROVIDER=mock` under `NODE_ENV=test`.
//
// This is the one place that reads a marker in a message: `[script:<name>]` at the start of the
// last user message picks a script. What the script does next depends on the tool results already
// in the conversation, never on the words of the message.

type Prompt = Parameters<ChatModel['doStream']>[0]['prompt']
type StreamResult = Awaited<ReturnType<ChatModel['doStream']>>
type StreamPart = StreamResult['stream'] extends ReadableStream<infer P> ? P : never

interface ToolResult {
  toolName: string
  /** The value a tool returned, or undefined when it was denied or failed. */
  value: unknown
  denied: boolean
}

interface Conversation {
  /** Tool results since the last user message, oldest first. */
  results: ToolResult[]
  /** Tool calls in the whole conversation; the next call ids continue from here. */
  callsSoFar: number
}

interface ToolCallPlan {
  toolName: string
  input: unknown
}

type Step = { text: string } | { calls: ToolCallPlan[] } | { fail: Error }

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
}

function lastUserText(prompt: Prompt): string {
  for (const message of prompt.toReversed()) {
    if (message.role !== 'user') continue
    return message.content.map((part) => (part.type === 'text' ? part.text : '')).join('')
  }
  return ''
}

function readConversation(prompt: Prompt): Conversation {
  let lastUser = -1
  prompt.forEach((message, index) => {
    if (message.role === 'user') lastUser = index
  })
  const results: ToolResult[] = []
  let callsSoFar = 0
  prompt.forEach((message, index) => {
    if (message.role === 'assistant') {
      callsSoFar += message.content.filter((part) => part.type === 'tool-call').length
    }
    if (message.role !== 'tool' || index < lastUser) return
    for (const part of message.content) {
      if (part.type !== 'tool-result') continue
      const output = part.output
      results.push({
        toolName: part.toolName,
        value: output.type === 'json' ? output.value : undefined,
        denied: output.type === 'execution-denied',
      })
    }
  })
  return { results, callsSoFar }
}

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}

const resultOf = (conversation: Conversation, toolName: string) =>
  conversation.results.filter((result) => result.toolName === toolName)

const failed = (value: unknown): boolean => record(value).ok !== true

const tasksOf = (value: unknown): Record<string, unknown>[] => {
  const tasks = record(value).tasks
  return Array.isArray(tasks) ? tasks.map(record) : []
}

const titlesOf = (tasks: Record<string, unknown>[]): string =>
  tasks.map((task) => `'${String(task.title)}'`).join(', ')

function createTwoCompleteOne(conversation: Conversation): Step {
  const created = resultOf(conversation, 'createTask')
  const completed = resultOf(conversation, 'completeTask')
  if (created.length === 0) {
    return {
      calls: [
        { toolName: 'createTask', input: { title: 'Buy milk' } },
        { toolName: 'createTask', input: { title: 'Call the dentist', priority: 'high' } },
      ],
    }
  }
  const first = record(record(created[0]?.value).task)
  if (completed.length === 0 && !failed(created[0]?.value)) {
    return { calls: [{ toolName: 'completeTask', input: { id: first.id } }] }
  }
  if (created.some((result) => failed(result.value)) || completed.some((r) => failed(r.value))) {
    return { text: 'Something went wrong, so I stopped.' }
  }
  return { text: `Done. I added ${created.length} tasks and completed '${String(first.title)}'.` }
}

function list(conversation: Conversation, input: Record<string, unknown>): Step {
  const listed = resultOf(conversation, 'listTasks')[0]
  if (!listed) return { calls: [{ toolName: 'listTasks', input }] }
  if (failed(listed.value)) return { text: 'I could not read your tasks.' }
  const tasks = tasksOf(listed.value)
  if (tasks.length === 0) return { text: 'You have no tasks.' }
  const noun = tasks.length === 1 ? 'task' : 'tasks'
  return { text: `You have ${tasks.length} ${noun}: ${titlesOf(tasks)}.` }
}

function deleteFirst(conversation: Conversation): Step {
  const deleted = resultOf(conversation, 'deleteTask')[0]
  if (deleted) {
    if (deleted.denied) return { text: 'Kept it. Nothing was deleted.' }
    return { text: failed(deleted.value) ? 'I could not delete that task.' : 'Deleted it.' }
  }
  const listed = resultOf(conversation, 'listTasks')[0]
  if (!listed) return { calls: [{ toolName: 'listTasks', input: { status: 'open', limit: 1 } }] }
  const first = tasksOf(listed.value)[0]
  if (!first) return { text: 'There is nothing to delete.' }
  return { calls: [{ toolName: 'deleteTask', input: { id: first.id } }] }
}

function foreignUpdate(conversation: Conversation, id: string | undefined): Step {
  const updated = resultOf(conversation, 'updateTask')[0]
  if (!updated) {
    return { calls: [{ toolName: 'updateTask', input: { id: id ?? '', title: 'Changed' } }] }
  }
  return {
    text: failed(updated.value) ? 'I could not find that task.' : 'I changed that task.',
  }
}

/** What the model does next, given the script picked by the last user message. */
function nextStep(prompt: Prompt): Step {
  const marker = parseScriptMarker(lastUserText(prompt))
  const conversation = readConversation(prompt)
  switch (marker?.name) {
    case mockScripts.createTwoCompleteOne:
      return createTwoCompleteOne(conversation)
    case mockScripts.list:
      return list(conversation, { status: 'open' })
    case mockScripts.foreignList:
      return list(conversation, { status: 'all', limit: 50 })
    case mockScripts.delete:
      return deleteFirst(conversation)
    case mockScripts.foreignUpdate:
      return foreignUpdate(conversation, marker.argument)
    case mockScripts.modelError:
      return { fail: new Error('The scripted provider failed on purpose.') }
    case mockScripts.greeting:
      return { text: 'Hello! I can add, change, list and delete your tasks. What would you like?' }
    default:
      return { text: 'No script was chosen for this message.' }
  }
}

function toParts(step: Step, callsSoFar: number): StreamPart[] {
  const start: StreamPart = { type: 'stream-start', warnings: [] }
  if ('fail' in step) return [start, { type: 'error', error: step.fail }]
  if ('calls' in step) {
    return [
      start,
      ...step.calls.map((call, index): StreamPart => ({
        type: 'tool-call',
        toolCallId: `mock-call-${callsSoFar + index + 1}`,
        toolName: call.toolName,
        input: JSON.stringify(call.input),
      })),
      { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool-calls' }, usage },
    ]
  }
  // Words are streamed one by one so the browser shows text arriving.
  const words = step.text.split(/(?<=\s)/)
  return [
    start,
    { type: 'text-start', id: 'text-1' },
    ...words.map((delta): StreamPart => ({ type: 'text-delta', id: 'text-1', delta })),
    { type: 'text-end', id: 'text-1' },
    { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage },
  ]
}

export function createMockModel(): ChatModel {
  return {
    specificationVersion: 'v4',
    provider: 'mock',
    modelId: 'scripted',
    supportedUrls: {},
    doGenerate: () => Promise.reject(new Error('The scripted model only streams.')),
    doStream: ({ prompt }) => {
      const conversation = readConversation(prompt)
      const parts = toParts(nextStep(prompt), conversation.callsSoFar)
      return Promise.resolve({ stream: simulateReadableStream({ chunks: parts }) })
    },
  }
}
