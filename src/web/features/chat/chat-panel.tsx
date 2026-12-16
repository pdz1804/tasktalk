import { useChat } from '@ai-sdk/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  DefaultChatTransport,
  isToolUIPart,
  lastAssistantMessageIsCompleteWithApprovalResponses,
} from 'ai'
import { CircleAlert, Unplug } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ErrorState } from '../../components/empty-state.tsx'
import { Button } from '../../components/ui/button.tsx'
import { apiFetch, apiSend, ApiError, toApiError, todayParam } from '../../lib/api.ts'
import { highlightStore } from '../../lib/highlight.ts'
import { invalidateAll } from '../../lib/query.ts'
import { Composer } from './composer.tsx'
import {
  announcements,
  approvalsIn,
  awaitsApproval,
  errorSentence,
  historyForNewMessage,
  historyForRetry,
  isRefusal,
  mayHaveChangedUnseen,
  receiptOf,
  UNSEEN_CHANGES_TEXT,
} from './conversation.ts'
import { MessageList } from './message-list.tsx'

export const NO_MODEL_TEXT = 'No AI model configured - set AI_API_KEY in .env'

export const EXAMPLE_PROMPTS = [
  'Add "Water the plants" for Friday',
  'What is due this week?',
  'Mark "Buy milk" as done',
]

/** The chat route through the app's one way out, with a refusal read into its own sentence. */
const chatFetch: typeof fetch = async (input, init) => {
  const response = await apiSend(input, init)
  if (!response.ok) throw await toApiError(response)
  return response
}

/** Refreshes the lists once for every receipt that arrives, and flashes the task it is about. */
function useReceiptEffects(messages: ReturnType<typeof useChat>['messages']) {
  const client = useQueryClient()
  const handled = useRef(new Set<string>())

  useEffect(() => {
    for (const message of messages) {
      for (const part of message.parts) {
        if (!isToolUIPart(part)) continue
        // A call id is only unique within its answer: a new chat may number its calls again.
        const key = `${message.id}:${part.toolCallId}`
        const receipt = receiptOf(part)
        if (!receipt || handled.current.has(key)) continue
        handled.current.add(key)
        void invalidateAll(client)
        if (receipt.action !== 'deleted') highlightStore.highlight(receipt.taskId)
      }
    }
  }, [messages, client])
}

/** Keeps the newest text in view unless the person has scrolled up to read. */
function useFollowBottom(content: unknown, status: string) {
  const ref = useRef<HTMLDivElement>(null)
  const following = useRef(true)

  useEffect(() => {
    const element = ref.current
    if (element && following.current) element.scrollTop = element.scrollHeight
  }, [content, status])

  return {
    ref,
    onScroll() {
      const element = ref.current
      if (!element) return
      following.current = element.scrollHeight - element.scrollTop - element.clientHeight < 48
    },
    follow() {
      following.current = true
    },
  }
}

export function ChatPanel() {
  const client = useQueryClient()
  const status = useQuery({
    queryKey: ['chat', 'status'],
    queryFn: () => apiFetch<{ configured: boolean }>('/chat/status'),
  })
  const [{ transport, sent }] = useState(() => {
    // The approvals a request has left with: only those can have been acted on.
    const sent = new Set<string>()
    const transport = new DefaultChatTransport({
      api: '/api/chat',
      body: () => todayParam(),
      fetch: (input, init) => {
        for (const id of approvalsIn(init?.body as string)) sent.add(id)
        return chatFetch(input, init)
      },
    })
    return { transport, sent }
  })
  const chat = useChat({
    transport,
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
    // A stopped or broken answer may have changed something before its receipt could arrive.
    onFinish: ({ isAbort, isError, isDisconnect }) => {
      if (isAbort || isError || isDisconnect) void invalidateAll(client)
    },
  })
  const { messages, error } = chat
  useReceiptEffects(messages)
  const { ref: listRef, onScroll, follow } = useFollowBottom(messages, chat.status)
  const [draft, setDraft] = useState('')
  // "Stop" leaves no error behind, so it is remembered until the next request.
  const [stopped, setStopped] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const panel = useRef<HTMLDivElement>(null)

  const configured = status.data?.configured === true
  const busy = chat.status === 'submitted' || chat.status === 'streaming'
  const pending = !busy && awaitsApproval(messages)
  const blocked = !configured || pending
  const broken = !busy && (stopped || error !== undefined)
  const unsure = broken && mayHaveChangedUnseen(messages, (id) => sent.has(id) && !isRefusal(error))

  // The question disables the message box, which would drop a keyboard user on the page body. The
  // question as a whole gets the focus: it can arrive mid-typing, and a button would take the next
  // Space or Enter as the answer. Focus somewhere else on the page is left alone.
  useEffect(() => {
    if (!pending) return
    const focused = document.activeElement
    if (focused !== document.body && !panel.current?.contains(focused)) return
    panel.current?.querySelector<HTMLElement>('[data-question]')?.focus()
  }, [pending])

  const send = (text: string) => {
    if (blocked || busy || text.trim() === '') return
    chat.setMessages(historyForNewMessage(messages, unsure))
    setStopped(false)
    follow()
    setDraft('')
    // The Send button can turn into Stop under the person's focus.
    input.current?.focus()
    void chat.sendMessage({ text: text.trim() })
  }

  // A suggestion is only a draft: the person reads it, changes it and sends it themselves.
  const suggest = (text: string) => {
    setDraft(text)
    input.current?.focus()
  }

  const retry = () => {
    setStopped(false)
    chat.setMessages(historyForRetry(messages))
    follow()
    input.current?.focus()
    void chat.sendMessage()
  }

  const startOver = () => {
    chat.clearError()
    chat.setMessages([])
    setStopped(false)
    input.current?.focus()
  }

  const stop = () => {
    input.current?.focus()
    setStopped(true)
    void chat.stop()
  }

  const answer = (id: string, approved: boolean) => {
    // The buttons go away with the answer, so focus moves to the conversation first.
    listRef.current?.focus()
    follow()
    setStopped(false)
    void chat.addToolApprovalResponse({ id, approved })
  }

  return (
    <div ref={panel} className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-14 shrink-0 items-center border-b border-fg px-4 md:max-lg:sr-only">
        <h2 className="font-display text-xl font-medium italic">Assistant</h2>
      </div>

      <div
        ref={listRef}
        onScroll={onScroll}
        tabIndex={0}
        role="region"
        aria-label="Messages"
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3"
      >
        {status.isError && (
          <ErrorState
            title="Could not check the assistant"
            description={status.error.message}
            onRetry={() => void status.refetch()}
          />
        )}
        {status.data && !status.data.configured && (
          <div className="flex items-start gap-2.5 rounded-control border border-line bg-raised px-3 py-2">
            <Unplug className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
            <p className="min-w-0 [overflow-wrap:anywhere]">{NO_MODEL_TEXT}</p>
          </div>
        )}
        {configured && messages.length === 0 && (
          <div className="flex flex-col gap-2 py-4">
            <p className="font-display text-xl font-medium">Ask about your tasks</p>
            <p className="text-fg-muted">
              Add, change and finish tasks by writing what you want. A suggestion fills the box; you
              send it.
            </p>
            {EXAMPLE_PROMPTS.map((prompt) => (
              <Button
                key={prompt}
                className="h-auto min-h-10 justify-start py-2 text-left whitespace-normal md:h-auto"
                onClick={() => suggest(prompt)}
              >
                {prompt}
              </Button>
            ))}
          </div>
        )}
        {messages.length > 0 && (
          <MessageList
            messages={messages}
            busy={busy}
            waiting={chat.status === 'submitted'}
            unsure={unsure}
            onAnswer={answer}
          />
        )}
        {(error !== undefined || unsure) && (
          <div
            role="alert"
            className="flex flex-col items-start gap-2 rounded-control border border-danger bg-raised px-3 py-2 [overflow-wrap:anywhere]"
          >
            <div className="flex items-start gap-2.5">
              <CircleAlert className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
              <p className="min-w-0">
                {unsure || !error ? UNSEEN_CHANGES_TEXT : errorSentence(error)}
              </p>
            </div>
            {error instanceof ApiError && error.code === 'PAYLOAD_TOO_LARGE' ? (
              <Button variant="secondary" onClick={startOver}>
                Start a new chat
              </Button>
            ) : unsure || !error ? null : (
              <Button variant="secondary" onClick={retry}>
                Try again
              </Button>
            )}
          </div>
        )}
      </div>

      <div role="log" aria-live="polite" aria-label="Assistant updates" className="sr-only">
        {announcements(messages, busy).map((entry) => (
          <p key={entry.key}>{entry.text}</p>
        ))}
      </div>

      <Composer
        value={draft}
        onChange={setDraft}
        onSend={() => send(draft)}
        onStop={stop}
        busy={busy}
        disabled={blocked}
        placeholder={pending ? 'Choose Delete or Keep first' : 'Write a message'}
        inputRef={input}
      />
    </div>
  )
}
