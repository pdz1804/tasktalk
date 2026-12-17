import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import type { Label } from '../../../shared/labels.ts'
import type { Priority, Task, UpdateTaskInput } from '../../../shared/tasks.ts'
import { toast } from '../../components/ui/toast.tsx'
import { ApiError, api, unwrap } from '../../lib/api.ts'
import { invalidateAll, queryKeys } from '../../lib/query.ts'
import { usePrefersReducedMotion } from '../../lib/use-media-query.ts'
import { completionsSeen, startCompletion, trackCompletion } from './completion.ts'
import { taskListsKey } from './queries.ts'

function patchCachedTask(client: QueryClient, taskId: string, patch: Partial<Task>): void {
  client.setQueriesData<Task[]>({ queryKey: taskListsKey }, (list) =>
    list?.map((task) => (task.id === taskId ? { ...task, ...patch } : task)),
  )
}

export const isNotFound = (error: unknown) =>
  error instanceof ApiError && error.code === 'NOT_FOUND'

/** A task that is gone is reported as such, and the lists are asked again so it leaves the screen. */
export function reportNotFound(client: QueryClient): void {
  toast({ title: 'Task not found', description: 'The list has been refreshed.', variant: 'error' })
  void invalidateAll(client)
}

const messageOf = (error: unknown) =>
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
  return useMutation({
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
    onError: (error, _change, context) => {
      if (context) patchCachedTask(client, task.id, context.before)
      if (isNotFound(error)) reportNotFound(client)
      else toast({ title: 'Could not save', description: messageOf(error), variant: 'error' })
    },
    // After a refusal too: the reads cancelled above are not started again by themselves.
    // A completed row leaves the list with this, so it waits until the change has been seen.
    onSettled: async () => {
      await completionsSeen()
      return invalidateAll(client)
    },
  })
}

/**
 * Title and due date: the old value stays until the server accepts the new one. Resolves with the
 * message to show next to the field, or nothing when there is nothing left to edit.
 */
export function useFieldSave(task: Task) {
  const client = useQueryClient()
  return async (input: UpdateTaskInput): Promise<string | undefined> => {
    try {
      const saved = await unwrap(
        await api.api.tasks[':id'].$patch({ param: { id: task.id }, json: input }),
      )
      patchCachedTask(client, task.id, saved)
      void invalidateAll(client)
      return undefined
    } catch (error) {
      if (!isNotFound(error)) return messageOf(error)
      reportNotFound(client)
      return undefined
    }
  }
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
