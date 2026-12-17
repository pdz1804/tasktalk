import { getToolName } from 'ai'
import {
  CircleAlert,
  CircleCheck,
  Loader,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Receipt } from '../../../shared/chat-tools.ts'
import { useLeaveChat } from '../../components/shell/app-shell.tsx'
import { Button } from '../../components/ui/button.tsx'
import { cn } from '../../lib/cn.ts'
import { highlightStore } from '../../lib/highlight.ts'
import { showTask } from '../tasks/reveal.ts'
import { failureOf, receiptOf } from './conversation.ts'
import type { ToolPart } from './conversation.ts'

const actionIcons: Record<Receipt['action'], LucideIcon> = {
  created: Plus,
  updated: Pencil,
  completed: CircleCheck,
  reopened: RotateCcw,
  deleted: Trash2,
}

// The arrival only slides: a scale would shrink the buttons below their touch size while it lasts.
const cardStyles =
  'flex w-full items-start gap-2.5 rounded-control border border-line bg-raised px-3 py-2 text-left [overflow-wrap:anywhere] motion-safe:animate-rise'

function Card({
  icon: Icon,
  children,
  muted = false,
}: {
  icon: LucideIcon
  children: ReactNode
  muted?: boolean
}) {
  return (
    <div className={cn(cardStyles, muted && 'text-fg-muted')}>
      <Icon className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

const count = (items: unknown, noun: string): string => {
  const n = Array.isArray(items) ? items.length : 0
  return `${n} ${noun}${n === 1 ? '' : 's'}`
}

function ReceiptCard({ receipt, gone }: { receipt: Receipt; gone: boolean }) {
  const Icon = actionIcons[receipt.action]
  const leaveChat = useLeaveChat()
  if (gone || receipt.action === 'deleted') return <Card icon={Icon}>{receipt.summary}</Card>
  return (
    <button
      type="button"
      title="Show this task in the list"
      className={cn(cardStyles, 'min-h-10 transition-colors hover:bg-hover')}
      // A person asking to see the task, unlike the flash a receipt's arrival causes: the chat
      // gets out of the way and the list goes to where the task is.
      onClick={() => {
        leaveChat()
        highlightStore.highlight(receipt.taskId)
        showTask(receipt.taskId)
      }}
    >
      <Icon className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
      <span className="min-w-0 flex-1">{receipt.summary}</span>
    </button>
  )
}

interface ToolCardProps {
  part: ToolPart
  /** An answer is being received, so an unfinished call may still finish. */
  busy: boolean
  /** The answer broke off and may have changed something. */
  unsure: boolean
  /** Task ids a later receipt reports as deleted. */
  deleted: Set<string>
  onAnswer: (approvalId: string, approved: boolean) => void
}

/** One tool call of the assistant, as a compact card. */
export function ToolCard({ part, busy, unsure, deleted, onAnswer }: ToolCardProps) {
  const name = getToolName(part)

  switch (part.state) {
    case 'approval-requested': {
      const { id, requestReason } = part.approval
      const question = requestReason ?? 'Delete this task?'
      return (
        <div
          role="group"
          aria-label={question}
          tabIndex={-1}
          data-question
          className={cn(cardStyles, 'flex-col gap-2.5 border-t-4 border-danger py-3')}
        >
          <div className="flex items-start gap-2.5">
            <span
              className="grid size-8 shrink-0 place-items-center rounded-control bg-danger-soft text-danger"
              aria-hidden
            >
              <Trash2 className="size-4" />
            </span>
            <p className="min-w-0 font-display text-lg font-medium">{question}</p>
          </div>
          {/* Keep comes first for the keyboard, so Tab then Enter never deletes; it is shown last. */}
          <div className="flex flex-row-reverse justify-end gap-2">
            <Button variant="secondary" onClick={() => onAnswer(id, false)}>
              Keep
            </Button>
            <Button variant="danger" onClick={() => onAnswer(id, true)}>
              Delete
            </Button>
          </div>
        </div>
      )
    }
    case 'output-denied': {
      const what = /^Delete (.*)\?$/.exec(part.approval.requestReason ?? '')?.[1]
      return <Card icon={ShieldCheck}>Kept {what ?? 'the task'}</Card>
    }
    case 'output-error':
      // The model may try again by itself, so this is a note and not the chat's error.
      return (
        <Card icon={CircleAlert} muted>
          {part.errorText}
        </Card>
      )
    case 'output-available': {
      const receipt = receiptOf(part)
      if (receipt) return <ReceiptCard receipt={receipt} gone={deleted.has(receipt.taskId)} />
      const failure = failureOf(part)
      if (failure) {
        return (
          <Card icon={CircleAlert}>
            <p className={failure.detail ? 'font-medium' : undefined}>{failure.headline}</p>
            {failure.detail && <p className="text-fg-muted">{failure.detail}</p>}
          </Card>
        )
      }
      const output = part.output as { tasks?: unknown; projects?: unknown } | null
      return (
        <Card icon={Search} muted>
          {name === 'listProjects'
            ? `Looked up ${count(output?.projects, 'project')}`
            : `Looked up ${count(output?.tasks, 'task')}`}
        </Card>
      )
    }
    default: {
      const waiting = !busy && part.state === 'approval-responded'
      let text = busy ? 'Working…' : 'Not finished'
      if (waiting) text = part.approval.approved ? 'Waiting to delete' : 'Keeping'
      if (waiting && unsure && part.approval.approved) text = 'May already be deleted'
      return (
        <Card icon={Loader} muted>
          {text}
        </Card>
      )
    }
  }
}
