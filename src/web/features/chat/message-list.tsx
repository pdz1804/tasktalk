import { isToolUIPart } from 'ai'
import type { UIMessage } from 'ai'
import { deletedTaskIds } from './conversation.ts'
import { ToolCard } from './tool-card.tsx'

interface MessageListProps {
  messages: UIMessage[]
  busy: boolean
  /** The last answer broke off and may have changed something. */
  unsure: boolean
  onAnswer: (approvalId: string, approved: boolean) => void
}

export function MessageList({ messages, busy, unsure, onAnswer }: MessageListProps) {
  const deleted = deletedTaskIds(messages)
  return (
    <ul aria-label="Conversation" className="flex flex-col gap-3">
      {messages.map((message) => {
        const mine = message.role === 'user'
        return (
          <li
            key={message.id}
            className={mine ? 'flex max-w-[85%] flex-col self-end' : 'flex flex-col gap-2'}
          >
            <span className="sr-only">{mine ? 'You:' : 'Assistant:'}</span>
            {message.parts.map((part, index) => {
              if (part.type === 'text') {
                if (!part.text) return null
                return (
                  <p
                    key={index}
                    className={
                      mine
                        ? 'rounded-lg bg-accent-soft px-3 py-2 whitespace-pre-wrap [overflow-wrap:anywhere]'
                        : 'whitespace-pre-wrap [overflow-wrap:anywhere]'
                    }
                  >
                    {part.text}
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
            })}
          </li>
        )
      })}
    </ul>
  )
}
