import { useEffect } from 'react'
import { dialogBus, useDialogRequest } from '../../lib/dialog-bus.ts'
import type { DialogRequest } from '../../lib/dialog-bus.ts'
import { BusConfirmDialog } from './confirm-dialog.tsx'
import { ProjectDialog } from './project-dialog.tsx'
import { TaskDialog } from './task-dialog.tsx'

const keys = new WeakMap<DialogRequest, number>()
let nextKey = 0

/** A new request starts a new dialog, so nothing typed into the previous one carries over. */
function keyOf(request: DialogRequest): number {
  const known = keys.get(request)
  if (known !== undefined) return known
  keys.set(request, ++nextKey)
  return nextKey
}

/**
 * The page's slide-over panels close on Escape too, so while a dialog is open the key stops here:
 * it still reaches the dialog's own listener, on the same node, and nothing further.
 *
 * Added once, before any dialog exists, to run ahead of the dialog's listener. That one closes the
 * dialog, and a browser renders before the event goes on: a handler inside the dialog, or one
 * added after it, would be gone by then.
 */
function useEscapeForDialogs(): void {
  useEffect(() => {
    const keep = (event: KeyboardEvent) => {
      const request = dialogBus.get()
      if (
        event.key === 'Escape' &&
        request &&
        ['task', 'project', 'confirm'].includes(request.kind)
      ) {
        event.stopPropagation()
      }
    }
    document.addEventListener('keydown', keep, true)
    return () => document.removeEventListener('keydown', keep, true)
  }, [])
}

/** Renders whatever the dialog bus asks for. */
export function EditingDialogs() {
  useEscapeForDialogs()
  // The bus outlives the page: a dialog left open by a lost session must not return with the next.
  useEffect(() => () => dialogBus.close(), [])
  const request = useDialogRequest()
  if (!request) return null
  switch (request.kind) {
    case 'task':
      return <TaskDialog key={keyOf(request)} request={request} />
    case 'project':
      return <ProjectDialog key={keyOf(request)} request={request} />
    case 'confirm':
      return <BusConfirmDialog key={keyOf(request)} request={request} />
  }
}
