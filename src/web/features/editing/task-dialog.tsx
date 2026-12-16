import { useEffect } from 'react'
import { ErrorState } from '../../components/empty-state.tsx'
import { Dialog, DialogContent } from '../../components/ui/dialog.tsx'
import type { DialogRequest } from '../../lib/dialog-bus.ts'
import { closeRequest, isNotFound, keepEscape, useGone } from './close.ts'
import { useTask } from './data.ts'
import { LoadingFields } from './loading.tsx'
import { TaskForm } from './task-form.tsx'

type TaskRequest = Extract<DialogRequest, { kind: 'task' }>
type EditRequest = Extract<TaskRequest, { mode: 'edit' }>

function ExistingTask({ request }: { request: EditRequest }) {
  const task = useTask(request.taskId)
  const gone = useGone(request)
  const missing = isNotFound(task.error)

  useEffect(() => {
    if (missing) gone('Task')
  }, [missing, gone])

  if (task.data) return <TaskForm request={request} task={task.data} />
  if (task.isError && !missing) {
    return (
      <ErrorState
        title="Could not load the task"
        description={task.error.message}
        onRetry={() => void task.refetch()}
      />
    )
  }
  return <LoadingFields />
}

export function TaskDialog({ request }: { request: TaskRequest }) {
  return (
    <Dialog open onOpenChange={(open) => !open && closeRequest(request)}>
      <DialogContent
        title={request.mode === 'create' ? 'New task' : 'Edit task'}
        onKeyDown={keepEscape}
      >
        {request.mode === 'create' ? (
          <TaskForm request={request} />
        ) : (
          <ExistingTask request={request} />
        )}
      </DialogContent>
    </Dialog>
  )
}
