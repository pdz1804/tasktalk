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
import { toolFailureSchema } from '../../../shared/chat-tools.ts'
import type { Receipt } from '../../../shared/chat-tools.ts'
import { Button } from '../../components/ui/button.tsx'
import { cn } from '../../lib/cn.ts'
import { highlightStore } from '../../lib/highlight.ts'
import { receiptOf } from './conversation.ts'
import type { ToolPart } from './conversation.ts'

const actionIcons: Record<Receipt['action'], LucideIcon> = {
  created: Plus,
  updated: Pencil,
  completed: CircleCheck,
  reopened: RotateCcw,
  deleted: Trash2,
}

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

const cardStyles =
  'flex w-full items-start gap-2 rounded-lg border border-line bg-raised px-3 py-2 text-left [overflow-wrap:anywhere]'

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
      <Icon className="mt-0.5 size-4 shrink-0 text-fg-muted" aria-hidden />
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
  if (gone || receipt.action === 'deleted') return <Card icon={Icon}>{receipt.summary}</Card>
  return (
    <button
      type="button"
      title="Show this task in the list"
      className={cn(cardStyles, 'min-h-10 transition-colors hover:bg-hover')}
      onClick={() => highlightStore.highlight(receipt.taskId)}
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
  /** Task ids a later receipt reports as deleted. */
  deleted: Set<string>
  onAnswer: (approvalId: string, approved: boolean) => void
}

/** One tool call of the assistant, as a compact card. */
export function ToolCard({ part, busy, deleted, onAnswer }: ToolCardProps) {
  const name = getToolName(part)

  switch (part.state) {
    case 'approval-requested': {
      const { id, requestReason } = part.approval
      const question = requestReason ?? 'Delete this task?'
      return (
        <div role="group" aria-label={question} className={cn(cardStyles, 'flex-col gap-2')}>
          <p className="font-medium">{question}</p>
          <div className="flex gap-2">
            <Button variant="danger" onClick={() => onAnswer(id, true)}>
              Delete
            </Button>
            <Button variant="secondary" onClick={() => onAnswer(id, false)}>
              Keep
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
      const failure = toolFailureSchema.safeParse(part.output)
      if (failure.success) {
        if (failure.data.code === 'NOT_FOUND' && meansMissingTask(name, part.input)) {
          return <Card icon={CircleAlert}>Could not find that task</Card>
        }
        return (
          <Card icon={CircleAlert}>
            <p className="font-medium">{failureHeadlines[name] ?? 'That did not work'}</p>
            <p className="text-fg-muted">{failure.data.message}</p>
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
    default:
      return (
        <Card icon={Loader} muted>
          {busy ? 'Working…' : 'Not finished'}
        </Card>
      )
  }
}
