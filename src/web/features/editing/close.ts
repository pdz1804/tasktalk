import { useQueryClient } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { toast } from '../../components/ui/toast.tsx'
import { ApiError } from '../../lib/api.ts'
import { dialogBus } from '../../lib/dialog-bus.ts'
import type { DialogRequest } from '../../lib/dialog-bus.ts'
import { invalidateAll } from '../../lib/query.ts'
import { taskKey } from './data.ts'

/** Closes only the dialog that asked: a late answer must not shut one opened since. */
export function closeRequest(request: DialogRequest): void {
  if (dialogBus.get() === request) dialogBus.close()
}

/**
 * The page's slide-over panels close on Escape too. A key pressed in a dialog, or in a list it
 * opened, is the dialog's alone.
 */
export function keepEscape(event: { key: string; stopPropagation: () => void }): void {
  if (event.key === 'Escape') event.stopPropagation()
}

export const isNotFound = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 404

/**
 * Closes the dialog and makes every list ask the server again. The dialog's own copy of its task
 * is dropped first: still in use until React has closed it, it would be asked for too.
 */
function closeAndRefresh(client: QueryClient, request: DialogRequest): void {
  if (dialogBus.get() === request && request.kind === 'task' && request.mode === 'edit') {
    client.removeQueries({ queryKey: taskKey(request.taskId) })
  }
  closeRequest(request)
  void invalidateAll(client)
}

/** After a successful change: the dialog goes away and every list asks the server again. */
export function useSaved(request: DialogRequest): () => void {
  const client = useQueryClient()
  return useCallback(() => closeAndRefresh(client, request), [client, request])
}

/** The thing being edited no longer exists: say so, close and show what is really there. */
export function useGone(request: DialogRequest): (what: 'Task' | 'Project') => void {
  const client = useQueryClient()
  return useCallback(
    (what) => {
      const open = dialogBus.get() === request
      closeAndRefresh(client, request)
      if (open) toast({ title: `${what} not found`, variant: 'error' })
    },
    [client, request],
  )
}
