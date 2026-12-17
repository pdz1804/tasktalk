import { isToolUIPart } from 'ai'
import type { UIMessage } from 'ai'
import { Sparkles } from 'lucide-react'
import type { ReactNode } from 'react'
import { deletedTaskIds } from './conversation.ts'
import { ToolCard } from './tool-card.tsx'

interface MessageListProps {
  messages: UIMessage[]
  busy: boolean
  /** A request is out and nothing of its answer has come back. */
  waiting: boolean
  /** The last answer broke off and may have changed something. */
  unsure: boolean
  onAnswer: (approvalId: string, approved: boolean) => void
}

const bubble = 'rounded-control px-3 py-2 whitespace-pre-wrap [overflow-wrap:anywhere]'

/** An answer can exist before it has anything to show. */
const hasContent = (message: UIMessage): boolean =>
  message.parts.some((part) => (part.type === 'text' ? part.text !== '' : isToolUIPart(part)))

function AssistantRow({ children }: { children: ReactNode }) {
  return (
    <li className="flex gap-2 motion-safe:animate-rise">
      <span
        className="grid size-7 shrink-0 place-items-center rounded-full border border-fg text-accent"
        aria-hidden
      >
        <Sparkles className="size-4" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
        <span className="sr-only">Assistant:</span>
        {children}
      </div>
    </li>
  )
}

/** Forced colours paint no gradient, so the words get a colour of their own there. */
function Thinking() {
  return (
    <p className="bg-[linear-gradient(100deg,var(--fg-muted)_35%,var(--fg)_50%,var(--fg-muted)_65%)] bg-[length:220%_100%] bg-clip-text py-1 text-transparent motion-safe:animate-shimmer forced-colors:bg-none forced-colors:text-[CanvasText]">
      Thinking…
    </p>
  )
}

export function MessageList({ messages, busy, waiting, unsure, onAnswer }: MessageListProps) {
  const deleted = deletedTaskIds(messages)
  const last = messages.at(-1)
  const thinking = busy && (last?.role !== 'assistant' || !hasContent(last))

  const partsOf = (message: UIMessage) =>
    message.parts.map((part, index) => {
      if (part.type === 'text') {
        if (!part.text) return null
        if (message.role === 'user') {
          return (
            <p key={index} className={`${bubble} bg-bubble-me text-bubble-me-fg`}>
              {part.text}
            </p>
          )
        }
        // A text cut off by an error keeps `streaming` for good: only the newest part is written.
        const writing =
          busy &&
          !waiting &&
          message === last &&
          index === message.parts.length - 1 &&
          part.state === 'streaming'
        return (
          <p
            key={index}
            className={`${bubble} max-w-full border border-line bg-raised font-display text-[1.05em]`}
          >
            {part.text}
            {writing && (
              <span
                data-caret
                aria-hidden
                className="ml-0.5 inline-block h-[1.1em] w-0.5 bg-accent align-text-bottom motion-safe:animate-blink"
              />
            )}
          </p>
        )
      }
      if (!isToolUIPart(part)) return null
      return (
        <ToolCard
          key={part.toolCallId}
          part={part}
          busy={busy}
          unsure={unsure}
          deleted={deleted}
          onAnswer={onAnswer}
        />
      )
    })

  // The thinking row and the answer that replaces it share a key, so React keeps the one element
  // and it does not fade in again. The key is the message being answered.
  const answerKey = (asked: UIMessage | undefined) => `answer-${asked?.id}`
  const rows = messages.map((message, index) => {
    if (message.role === 'user') {
      return (
        <li
          key={message.id}
          className="flex max-w-[85%] flex-col items-end self-end motion-safe:animate-rise"
        >
          <span className="sr-only">You:</span>
          {partsOf(message)}
        </li>
      )
    }
    if (!hasContent(message)) return null
    return (
      <AssistantRow key={answerKey(messages[index - 1])}>
        {partsOf(message)}
        {/* A continued answer keeps its row, so the wait is shown at its end. */}
        {waiting && message === last && <Thinking />}
      </AssistantRow>
    )
  })
  if (thinking) {
    // An answer with nothing to show yet has no row of its own.
    const asked = last?.role === 'assistant' ? messages.at(-2) : last
    rows.push(
      <AssistantRow key={answerKey(asked)}>
        <Thinking />
      </AssistantRow>,
    )
  }

  return (
    <ul aria-label="Conversation" className="flex flex-col gap-3">
      {rows}
    </ul>
  )
}
