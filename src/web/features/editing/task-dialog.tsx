import { useEffect } from 'react'
import { ErrorState } from '../../components/empty-state.tsx'
import { Dialog, DialogContent } from '../../components/ui/dialog.tsx'
import type { DialogRequest } from '../../lib/dialog-bus.ts'
import { closeRequest, isNotFound, useGone } from './close.ts'
import { useTask } from './data.ts'
import { LoadingFields } from './loading.tsx'
import { TaskForm } from './task-form.tsx'
import { useSubmit } from './use-submit.ts'
import type { Submit } from './use-submit.ts'

type TaskRequest = Extract<DialogRequest, { kind: 'task' }>
type EditRequest = Extract<TaskRequest, { mode: 'edit' }>

function ExistingTask({ request, submit }: { request: EditRequest; submit: Submit }) {
  const task = useTask(request.taskId)
  const gone = useGone(request)
  const missing = isNotFound(task.error)

  useEffect(() => {
    if (missing) gone('Task')
  }, [missing, gone])

  if (task.data) return <TaskForm request={request} submit={submit} task={task.data} />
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
  const submit = useSubmit()

  return (
    <Dialog open onOpenChange={(open) => !open && !submit.pending && closeRequest(request)}>
      <DialogContent title={request.mode === 'create' ? 'New task' : 'Edit task'}>
        {request.mode === 'create' ? (
          <TaskForm request={request} submit={submit} />
        ) : (
          <ExistingTask request={request} submit={submit} />
        )}
      </DialogContent>
    </Dialog>
  )
}
