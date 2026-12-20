import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type { TaskDropTarget } from '../../components/shell/app-shell.tsx'
import type { Label } from '../../../shared/labels.ts'
import type { BulkTaskInput, Priority, Task, UpdateTaskInput } from '../../../shared/tasks.ts'
import { toast } from '../../components/ui/toast.tsx'
import { ApiError, api, unwrap } from '../../lib/api.ts'
import { invalidateAll, queryKeys } from '../../lib/query.ts'
import { usePrefersReducedMotion } from '../../lib/use-media-query.ts'
import { completionsSeen, startCompletion, trackCompletion } from './completion.ts'
import { taskListsKey } from './queries.ts'
import { TIMEOUT_UNKNOWN } from './recovery.tsx'
import type { RecoveryUi } from './recovery.tsx'

function patchCachedTask(client: QueryClient, taskId: string, patch: Partial<Task>): void {
  client.setQueriesData<Task[]>({ queryKey: taskListsKey }, (list) =>
    list?.map((task) => (task.id === taskId ? { ...task, ...patch } : task)),
  )
}

export const isNotFound = (error: unknown) =>
  error instanceof ApiError && error.code === 'NOT_FOUND'

export const isTimeout = (error: unknown): boolean =>
  error instanceof ApiError && error.code === 'TIMEOUT'

/** A task that is gone is reported as such, and the lists are asked again so it leaves the screen. */
export function reportNotFound(client: QueryClient): void {
  toast({ title: 'Task not found', description: 'The list has been refreshed.', variant: 'error' })
  void invalidateAll(client)
}

export const messageOf = (error: unknown) =>
  error instanceof ApiError
    ? (Object.values(error.fields ?? {})[0] ?? error.message)
    : 'Something went wrong. Try again.'

type Change =
  /** `leaves`: the list holds open tasks only, so completing takes the row off the screen. */
  { kind: 'status'; done: boolean; leaves: boolean } | { kind: 'priority'; priority: Priority }

// Only a row that is on its way out has anything to be seen before the lists are asked again.
// Where it stays, holding them back would only keep its controls locked.
const isLeaving = (change: Change) => change.kind === 'status' && change.done && change.leaves

/** Checkbox and priority: the row changes at once and goes back when the server refuses. */
export function useQuickChange(task: Task) {
  const client = useQueryClient()
  const reducedMotion = usePrefersReducedMotion()
  const [pending, setPending] = useState<Change | null>(null)
  const [recovery, setRecovery] = useState<RecoveryUi>()
  const mutation = useMutation({
    mutationFn: async (change: Change) => {
      const param = { id: task.id }
      if (change.kind === 'priority') {
        const json = { priority: change.priority }
        return unwrap(await api.api.tasks[':id'].$patch({ param, json }))
      }
      const route = api.api.tasks[':id']
      const request = (change.done ? route.complete : route.reopen).$post({ param })
      if (isLeaving(change)) trackCompletion(request)
      return unwrap(await request)
    },
    onMutate: async (change) => {
      if (isLeaving(change)) startCompletion(reducedMotion)
      await client.cancelQueries({ queryKey: taskListsKey })
      const before: Partial<Task> =
        change.kind === 'status' ? { status: task.status } : { priority: task.priority }
      const after: Partial<Task> =
        change.kind === 'status'
          ? { status: change.done ? 'done' : 'open' }
          : { priority: change.priority }
      patchCachedTask(client, task.id, after)
      return { before }
    },
    onError: (error, change, context) => {
      if (context) patchCachedTask(client, task.id, context.before)
      if (isNotFound(error)) reportNotFound(client)
      // A timed-out change is unresolved: the row shows its check-first retry instead of a toast.
      else if (isTimeout(error)) {
        setPending(change)
        setRecovery({ phase: 'unknown' })
      } else toast({ title: 'Could not save', description: messageOf(error), variant: 'error' })
    },
    // After a refusal too: the reads cancelled above are not started again by themselves.
    // A completed row leaves the list with this, so it waits until the change has been seen.
    onSettled: async () => {
      await completionsSeen()
      return invalidateAll(client)
    },
  })
  const retry = async () => {
    if (!pending) return
    setRecovery({ phase: 'checking' })
    try {
      const applied = await checkTaskState(client, task.id, (current) =>
        pending.kind === 'status'
          ? current.status === (pending.done ? 'done' : 'open')
          : current.priority === pending.priority,
      )
      if (applied) {
        setPending(null)
        setRecovery(undefined)
      } else setRecovery({ phase: 'not-applied' })
    } catch {
      setRecovery({ phase: 'check-failed' })
    }
  }
  const resubmit = () => {
    if (!pending || mutation.isPending) return
    const change = pending
    setRecovery(undefined)
    mutation.mutate(change)
  }
  const dismiss = () => {
    setPending(null)
    setRecovery(undefined)
    void invalidateAll(client)
  }
  return {
    ...mutation,
    recovery,
    retry: () => void retry(),
    resubmit,
    dismiss,
  }
}

export interface SaveFailure {
  message: string
  timeout?: boolean
}

export type SaveOutcome = { ok: true } | { ok: false; failure: SaveFailure }

/**
 * Title and due date: the old value stays until the server accepts the new one. A timeout keeps
 * the draft and offers a server check instead of sending the change again.
 */
export function useFieldSave(task: Task) {
  const client = useQueryClient()
  const save = async (input: UpdateTaskInput): Promise<SaveOutcome> => {
    try {
      const saved = await unwrap(
        await api.api.tasks[':id'].$patch({ param: { id: task.id }, json: input }),
      )
      patchCachedTask(client, task.id, saved)
      void invalidateAll(client)
      return { ok: true }
    } catch (error) {
      if (isNotFound(error)) {
        reportNotFound(client)
        return { ok: true }
      }
      if (isTimeout(error)) {
        return { ok: false, failure: { message: TIMEOUT_UNKNOWN, timeout: true } }
      }
      return { ok: false, failure: { message: messageOf(error) } }
    }
  }
  const check = async (input: UpdateTaskInput): Promise<boolean> => {
    try {
      const current = await unwrap(await api.api.tasks[':id'].$get({ param: { id: task.id } }))
      const matches = Object.entries(input).every(([key, value]) => {
        const actual = (current as unknown as Record<string, unknown>)[key]
        return key === 'title' ? actual === value : (actual ?? null) === (value ?? null)
      })
      if (matches) {
        patchCachedTask(client, task.id, current)
        void invalidateAll(client)
      }
      return matches
    } catch (error) {
      if (isNotFound(error)) {
        reportNotFound(client)
        return true
      }
      throw error
    }
  }
  return { save, check }
}

/** Used by the confirm dialog, which shows what is thrown. */
export function useDeleteLabel() {
  const client = useQueryClient()
  return async (labelId: string): Promise<void> => {
    try {
      await unwrap(await api.api.labels[':id'].$delete({ param: { id: labelId } }))
    } catch (error) {
      // Already gone is what the person wanted.
      if (!isNotFound(error)) throw error
    }
    // Not awaited: the caller leaves the label's page before the refreshed list says it is gone.
    // The label is taken off the sidebar at once, so it is gone when the dialog gives focus back.
    client.setQueryData<Label[]>(queryKeys.labels.all, (labels) =>
      labels?.filter((label) => label.id !== labelId),
    )
    void invalidateAll(client)
  }
}

/** The move a drag target asks for, shared by dropping a row and the Move to menu. */
export function moveInput(
  taskIds: readonly string[],
  target: TaskDropTarget,
  today: string,
): BulkTaskInput {
  return target.kind === 'today'
    ? { action: 'setDueDate', taskIds: [...taskIds], dueDate: today }
    : { action: 'move', taskIds: [...taskIds], projectId: target.projectId }
}

/** One transaction for any bulk change; a missing or foreign id returns NOT_FOUND and changes nothing. */
export async function sendBulk(input: BulkTaskInput): Promise<void> {
  await unwrap(await api.api.tasks.bulk.$post({ json: input }))
}

async function readAllTasks(today: string): Promise<Task[]> {
  return unwrap(await api.api.tasks.$get({ query: { today, status: 'all' } }))
}

async function taskMatches(taskId: string, matches: (task: Task) => boolean): Promise<boolean> {
  return matches(await unwrap(await api.api.tasks[':id'].$get({ param: { id: taskId } })))
}

/** Reads the server's current state to tell whether a timed-out bulk change landed. */
export async function checkBulkApplied(today: string, input: BulkTaskInput): Promise<boolean> {
  const tasks = await readAllTasks(today)
  const byId = new Map(tasks.map((task) => [task.id, task]))
  if (input.action === 'delete') return input.taskIds.every((id) => !byId.has(id))
  return input.taskIds.every((id) => {
    const task = byId.get(id)
    if (!task) return false
    switch (input.action) {
      case 'complete':
        return task.status === 'done'
      case 'reopen':
        return task.status === 'open'
      case 'move':
        return task.projectId === input.projectId
      case 'setPriority':
        return task.priority === input.priority
      case 'setDueDate':
        return task.dueDate === input.dueDate
    }
  })
}

interface QuickAddMatchInput {
  title: string
  dueDate: string | null
  priority: Priority
  projectId: string | undefined
}

async function matchingTasks(today: string, input: QuickAddMatchInput): Promise<Task[]> {
  // The search text is capped below the title limit; the exact title decides the match.
  const found = await unwrap(
    await api.api.tasks.$get({
      query: { today, status: 'all', q: input.title.slice(0, 100) },
    }),
  )
  return found.filter(
    (task) =>
      task.title === input.title &&
      (task.dueDate ?? null) === input.dueDate &&
      task.priority === input.priority &&
      (input.projectId === undefined || task.projectId === input.projectId),
  )
}

/** Ids of tasks that already match the quick-add input, read before the request is sent. */
export async function knownMatches(
  today: string,
  input: QuickAddMatchInput,
): Promise<ReadonlySet<string>> {
  return new Set((await matchingTasks(today, input)).map((task) => task.id))
}

/** Checks a timed-out quick add by looking for a matching task with an id not seen before sending. */
export async function checkCreated(
  today: string,
  input: QuickAddMatchInput,
  seen: ReadonlySet<string>,
): Promise<boolean> {
  return (await matchingTasks(today, input)).some((task) => !seen.has(task.id))
}

/** Reads one task to tell whether a timed-out inline change landed; a gone task counts as settled. */
export async function checkTaskState(
  client: QueryClient,
  taskId: string,
  matches: (task: Task) => boolean,
): Promise<boolean> {
  try {
    const applied = await taskMatches(taskId, matches)
    if (applied) void invalidateAll(client)
    return applied
  } catch (error) {
    if (isNotFound(error)) {
      reportNotFound(client)
      return true
    }
    throw error
  }
}
