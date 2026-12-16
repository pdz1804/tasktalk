import { useDialogRequest } from '../../lib/dialog-bus.ts'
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

/** Renders whatever the dialog bus asks for. */
export function EditingDialogs() {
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
