import { getToolName, isToolUIPart } from 'ai'
import type { UIMessage } from 'ai'
import { receiptSchema } from '../../../shared/chat-tools.ts'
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

/** The history a new message is sent after. */
export const historyForNewMessage = (messages: UIMessage[]): UIMessage[] =>
  withoutUnfinished(messages, false)

/**
 * The history "Try again" sends. A broken answer that already did something is continued, so its
 * receipts stay and nothing is done twice; one that did nothing is dropped and asked for again.
 */
export function historyForRetry(messages: UIMessage[]): UIMessage[] {
  const last = messages.at(-1)
  const didSomething =
    last !== undefined &&
    toolParts(last).some((part) => SETTLED.has(part.state) || part.state === 'approval-responded')
  const kept = last?.role === 'assistant' && !didSomething ? messages.slice(0, -1) : messages
  return withoutUnfinished(kept, true)
}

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
 * What a screen reader is told, in order: each finished sentence of the assistant, each receipt and
 * each delete question. Entries are only ever added, so each is read once.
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
      if (receipt) entries.push({ key, text: receipt.summary })
      else if (part.state === 'approval-requested') {
        const question = part.approval.requestReason ?? `Confirm ${getToolName(part)}?`
        entries.push({ key: `${key}-question`, text: question })
      } else if (part.state === 'output-denied') entries.push({ key, text: 'Nothing was deleted.' })
    })
  })
  return entries
}
