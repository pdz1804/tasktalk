import { getToolName, isToolUIPart } from 'ai'
import type { UIMessage } from 'ai'
import { receiptSchema, toolFailureSchema } from '../../../shared/chat-tools.ts'
import type { Receipt } from '../../../shared/chat-tools.ts'
import { ApiError } from '../../lib/api.ts'

// Pure reading and repairing of the `useChat` message list.

export type ToolPart = Extract<UIMessage['parts'][number], { toolCallId: string }>

export function receiptOf(part: ToolPart): Receipt | undefined {
  if (part.state !== 'output-available') return undefined
  const output = part.output as { ok?: unknown; receipt?: unknown } | null
  if (output?.ok !== true) return undefined
  const parsed = receiptSchema.safeParse(output.receipt)
  return parsed.success ? parsed.data : undefined
}

const toolParts = (message: UIMessage): ToolPart[] => message.parts.filter(isToolUIPart)

const failureHeadlines: Record<string, string> = {
  listProjects: 'Could not list the projects',
  listTasks: 'Could not list the tasks',
  createTask: 'Could not create the task',
  updateTask: 'Could not update the task',
  completeTask: 'Could not complete the task',
  deleteTask: 'Could not delete the task',
}

/** A change of project can miss the project instead, and then the server's sentence says so. */
const meansMissingTask = (name: string, input: unknown): boolean =>
  name === 'completeTask' ||
  name === 'deleteTask' ||
  (name === 'updateTask' && (input as { projectId?: unknown } | null)?.projectId === undefined)

/** What a card says, and the live region announces, for a call that was answered with a failure. */
export function failureOf(part: ToolPart): { headline: string; detail?: string } | undefined {
  if (part.state !== 'output-available') return undefined
  const failure = toolFailureSchema.safeParse(part.output)
  if (!failure.success) return undefined
  const name = getToolName(part)
  if (failure.data.code === 'NOT_FOUND' && meansMissingTask(name, part.input)) {
    return { headline: 'Could not find that task' }
  }
  return {
    headline: failureHeadlines[name] ?? 'That did not work',
    detail: failure.data.message,
  }
}

/** A delete the person has not answered yet. Nothing else may be sent while there is one. */
export function awaitsApproval(messages: UIMessage[]): boolean {
  const last = messages.at(-1)
  return last !== undefined && toolParts(last).some((part) => part.state === 'approval-requested')
}

/** The ids of tasks a receipt says were deleted: their older receipts lead nowhere. */
export function deletedTaskIds(messages: UIMessage[]): Set<string> {
  const ids = new Set<string>()
  for (const message of messages) {
    for (const part of toolParts(message)) {
      const receipt = receiptOf(part)
      if (receipt?.action === 'deleted') ids.add(receipt.taskId)
    }
  }
  return ids
}

const SETTLED = new Set(['output-available', 'output-error', 'output-denied'])

/**
 * Removes tool calls that never got a result (a stopped or broken answer): the server cannot send
 * them back to the model. An answered approval is kept only in the message being continued.
 */
function withoutUnfinished(messages: UIMessage[], continued: boolean): UIMessage[] {
  return messages.flatMap((message, index) => {
    const keepAnswer = continued && index === messages.length - 1
    const parts = message.parts.filter(
      (part) =>
        !isToolUIPart(part) ||
        SETTLED.has(part.state) ||
        (keepAnswer && part.state === 'approval-responded'),
    )
    return parts.some((part) => part.type !== 'step-start') ? [{ ...message, parts }] : []
  })
}

const CHANGING_TOOLS = new Set(['createTask', 'updateTask', 'completeTask'])

/**
 * True for a call that may have changed tasks although no result arrived: a create or change that
 * was asked for, or an approved delete whose approval may have reached the server.
 */
function ranUnseen(part: ToolPart, delivered: (approvalId: string) => boolean): boolean {
  if (part.state === 'approval-responded') {
    const { id, approved } = part.approval
    return approved && getToolName(part) === 'deleteTask' && delivered(id)
  }
  return (
    CHANGING_TOOLS.has(getToolName(part)) &&
    (part.state === 'input-streaming' || part.state === 'input-available')
  )
}

/**
 * True when the broken answer may have changed something unseen, so asking again could do it
 * twice. `delivered` says whether the server may have acted on an approval.
 */
export function mayHaveChangedUnseen(
  messages: UIMessage[],
  delivered: (approvalId: string) => boolean,
): boolean {
  const last = messages.at(-1)
  return last !== undefined && toolParts(last).some((part) => ranUnseen(part, delivered))
}

/** The approvals a request body carries to the server. */
export function approvalsIn(body: string): string[] {
  const { messages } = JSON.parse(body) as { messages: UIMessage[] }
  return messages.flatMap((message) =>
    toolParts(message).flatMap((part) =>
      part.state === 'approval-responded' ? [part.approval.id] : [],
    ),
  )
}

/** The server turned the request down, so it ran nothing. A lost or failed reply does not say so. */
export const isRefusal = (error: Error | undefined): boolean =>
  error instanceof ApiError && error.status >= 400 && error.status < 500

export const BROKEN_ANSWER_NOTE = 'This answer broke off; some changes may already be saved.'

/**
 * The history a new message is sent after. When `unseen`, the calls that are removed leave a note
 * in their place, so the person and the model still know that something may have happened.
 */
export function historyForNewMessage(messages: UIMessage[], unseen: boolean): UIMessage[] {
  const last = messages.at(-1)
  if (!unseen || last === undefined) return withoutUnfinished(messages, false)
  const noted: UIMessage = {
    ...last,
    parts: [
      ...last.parts,
      { type: 'step-start' },
      { type: 'text', text: BROKEN_ANSWER_NOTE, state: 'done' },
    ],
  }
  return withoutUnfinished([...messages.slice(0, -1), noted], false)
}

/**
 * The history "Try again" sends, when `mayHaveChangedUnseen` is false. A broken answer with a
 * result is continued, so its receipts stay; one without is dropped and asked for again.
 */
export function historyForRetry(messages: UIMessage[]): UIMessage[] {
  const last = messages.at(-1)
  const didSomething =
    last !== undefined &&
    toolParts(last).some((part) => SETTLED.has(part.state) || part.state === 'approval-responded')
  const kept = last?.role === 'assistant' && !didSomething ? messages.slice(0, -1) : messages
  return withoutUnfinished(kept, true)
}

export const UNSEEN_CHANGES_TEXT =
  'The answer broke off. Some changes may already be saved. Check your list, then write again.'

export const CONNECTION_ERROR_TEXT = 'The connection was lost before the answer finished.'

/**
 * The one sentence shown for a failed request. A refusal arrives as an `ApiError`, a failure of the
 * stream as a plain `Error` with the server's sentence; anything else is a browser or SDK fault
 * whose text means nothing to the person.
 */
export function errorSentence(error: Error): string {
  if (error instanceof ApiError || error.name === 'Error') return error.message
  return CONNECTION_ERROR_TEXT
}

export interface Announcement {
  key: string
  text: string
}

/**
 * What a screen reader is told, in order: each finished sentence of the assistant, each receipt or
 * failure and each delete question. Entries are only ever added, so each is read once.
 */
export function announcements(messages: UIMessage[], streaming: boolean): Announcement[] {
  const entries: Announcement[] = []
  messages.forEach((message, messageIndex) => {
    if (message.role !== 'assistant') return
    message.parts.forEach((part, index) => {
      const key = `${message.id}-${index}`
      if (part.type === 'text') {
        const sentences = part.text.split(/(?<=[.!?])\s+|\n+/).filter(Boolean)
        const unfinished =
          streaming && messageIndex === messages.length - 1 && part.state !== 'done'
        if (unfinished && !/[.!?\n]\s*$/.test(part.text)) sentences.pop()
        sentences.forEach((text, n) => entries.push({ key: `${key}-${n}`, text }))
        return
      }
      if (!isToolUIPart(part)) return
      const receipt = receiptOf(part)
      const failure = failureOf(part)
      if (receipt) entries.push({ key, text: receipt.summary })
      else if (failure) entries.push({ key, text: failure.headline })
      else if (part.state === 'output-error') entries.push({ key, text: part.errorText })
      else if (part.state === 'approval-requested') {
        const question = part.approval.requestReason ?? `Confirm ${getToolName(part)}?`
        entries.push({ key: `${key}-question`, text: question })
      } else if (part.state === 'output-denied') entries.push({ key, text: 'Nothing was deleted.' })
    })
  })
  return entries
}
