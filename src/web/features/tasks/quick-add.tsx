import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { limits } from '../../../shared/limits.ts'
import type { Project } from '../../../shared/projects.ts'
import { dateSchema, taskTitleSchema } from '../../../shared/tasks.ts'
import type { Priority } from '../../../shared/tasks.ts'
import { Button } from '../../components/ui/button.tsx'
import { Input } from '../../components/ui/input.tsx'
import { Select } from '../../components/ui/select.tsx'
import { api, unwrap } from '../../lib/api.ts'
import { invalidateAll } from '../../lib/query.ts'
import { checkCreated, isTimeout, knownMatches, messageOf } from './mutations.ts'
import { priorityOptions } from './priority.ts'
import { RecoveryNotice } from './recovery.tsx'
import type { RecoveryUi } from './recovery.tsx'
import { useToday } from './use-today.ts'

interface QuickAddInput {
  title: string
  dueDate: string | null
  priority: Priority
  projectId: string | undefined
}

/**
 * Adds a task from the list itself. Only the title field becomes the title; the date, priority and
 * project are the controls beside it, never read out of the words.
 */
export function QuickAdd({
  projects,
  defaultProjectId,
}: {
  projects: Project[]
  defaultProjectId?: string
}) {
  const today = useToday()
  const client = useQueryClient()
  const inboxId = projects.find((project) => project.isInbox)?.id
  const [title, setTitle] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [priority, setPriority] = useState<Priority>('medium')
  const [pickedProject, setPickedProject] = useState<string | undefined>(defaultProjectId)
  const projectId = pickedProject ?? inboxId ?? ''
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const [status, setStatus] = useState<string>()
  const [pending, setPending] = useState<{ input: QuickAddInput; seen: ReadonlySet<string> }>()
  const [recovery, setRecovery] = useState<RecoveryUi>()

  const locked = saving || recovery !== undefined

  const reset = () => {
    setTitle('')
    setDueDate('')
    setPriority('medium')
    setPickedProject(defaultProjectId)
  }

  const send = async (input: QuickAddInput) => {
    setSaving(true)
    setError(undefined)
    setRecovery(undefined)
    setStatus(undefined)
    let seen: ReadonlySet<string> | undefined
    try {
      // A matching task that existed before the send must not later pass as the new one.
      seen = await knownMatches(today, input)
      await unwrap(
        await api.api.tasks.$post({
          json: {
            title: input.title,
            dueDate: input.dueDate,
            priority: input.priority,
            ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
          },
        }),
      )
      reset()
      setPending(undefined)
      setStatus('The task was added.')
      void invalidateAll(client)
    } catch (sendError) {
      if (isTimeout(sendError) && seen) {
        setPending({ input, seen })
        setRecovery({ phase: 'unknown' })
      } else {
        setError(messageOf(sendError))
      }
    } finally {
      setSaving(false)
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (locked) return
    const checkedTitle = taskTitleSchema.safeParse(title)
    if (!checkedTitle.success) {
      setError(checkedTitle.error.issues[0]?.message)
      return
    }
    const checkedDate = dueDate ? dateSchema.safeParse(dueDate) : undefined
    if (checkedDate && !checkedDate.success) {
      setError(checkedDate.error.issues[0]?.message)
      return
    }
    const input: QuickAddInput = {
      title: checkedTitle.data,
      dueDate: dueDate || null,
      priority,
      projectId: projectId || undefined,
    }
    void send(input)
  }

  const tryAgain = async () => {
    if (!pending) return
    setRecovery({ phase: 'checking' })
    try {
      if (await checkCreated(today, pending.input, pending.seen)) {
        reset()
        setPending(undefined)
        setRecovery(undefined)
        setStatus('The task was added.')
        void invalidateAll(client)
      } else {
        setRecovery({ phase: 'not-applied' })
      }
    } catch {
      setRecovery({ phase: 'check-failed' })
    }
  }

  const projectOptions = projects.map((project) => ({ value: project.id, label: project.name }))

  return (
    <div className="flex flex-col gap-1">
      <form
        onSubmit={submit}
        className="flex flex-col gap-2 rounded-panel border border-line bg-panel p-2 md:flex-row md:flex-wrap md:items-center"
      >
        <Input
          aria-label="Quick add title"
          placeholder="Add a task"
          value={title}
          maxLength={limits.taskTitle.max}
          disabled={locked}
          // flex-1 in the phone column would size the height from a zero basis; grow only in the row.
          className="min-w-40 md:flex-1"
          onChange={(event) => setTitle(event.target.value)}
        />
        <Input
          type="date"
          aria-label="Quick add due date"
          value={dueDate}
          disabled={locked}
          className="w-auto"
          onChange={(event) => setDueDate(event.target.value)}
        />
        <Select
          aria-label="Quick add priority"
          className="w-auto"
          options={priorityOptions}
          value={priority}
          disabled={locked}
          onValueChange={(value) => setPriority(value as Priority)}
        />
        <Select
          aria-label="Quick add project"
          // Radix drops a class on its value span, so shortening it is done from the trigger.
          className="w-auto max-w-40 [&>span:first-child]:min-w-0 [&>span:first-child]:truncate"
          placeholder="Inbox"
          options={projectOptions}
          value={projectId}
          disabled={locked}
          onValueChange={setPickedProject}
        />
        <Button type="submit" variant="primary" disabled={locked}>
          Quick add
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {status && (
        <p role="status" className="text-sm text-fg-muted">
          {status}
        </p>
      )}
      {recovery && (
        <div className="flex flex-wrap items-center gap-2">
          <RecoveryNotice
            state={recovery}
            className="text-sm"
            onTryAgain={() => void tryAgain()}
            onResubmit={() => {
              if (pending) void send(pending.input)
            }}
            onDismiss={() => {
              setRecovery(undefined)
              setPending(undefined)
              void invalidateAll(client)
            }}
          />
        </div>
      )}
    </div>
  )
}
