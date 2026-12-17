import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { createTaskInputSchema, priorities, updateTaskInputSchema } from '../../../shared/tasks.ts'
import type { Priority, Task, UpdateTaskInput } from '../../../shared/tasks.ts'
import { Button } from '../../components/ui/button.tsx'
import { controlStyles, Input } from '../../components/ui/input.tsx'
import { Select } from '../../components/ui/select.tsx'
import { api, unwrap } from '../../lib/api.ts'
import { cn } from '../../lib/cn.ts'
import type { DialogRequest } from '../../lib/dialog-bus.ts'
import { closeRequest, isNotFound, useGone, useSaved } from './close.ts'
import { ConfirmDialog } from './confirm-dialog.tsx'
import { useLabels, useProjects } from './data.ts'
import { Field, FormError } from './field.tsx'
import { schemaErrors, serverErrors } from './form-errors.ts'
import type { FormErrors } from './form-errors.ts'
import { LabelField } from './label-field.tsx'
import { addLabel, sameName } from './labels.ts'
import type { Submit } from './use-submit.ts'

type TaskRequest = Extract<DialogRequest, { kind: 'task' }>

const fieldNames = ['title', 'notes', 'dueDate', 'priority', 'projectId', 'labels']

const priorityOptions = priorities.map((value) => ({
  value,
  label: value[0]!.toUpperCase() + value.slice(1),
}))

interface Values {
  title: string
  notes: string
  dueDate: string | null
  priority: Priority
  projectId: string | undefined
  labels: string[]
}

const lines = (text: string) => text.replace(/\r\n?/g, '\n')

/** Only what the person changed, so a save never undoes a change made elsewhere meanwhile. */
function changesTo(task: Task, values: Values): UpdateTaskInput {
  const changes: UpdateTaskInput = {}
  if (values.title.trim() !== task.title) changes.title = values.title
  if (lines(values.notes) !== lines(task.notes ?? '')) changes.notes = values.notes || null
  if (values.dueDate !== task.dueDate) changes.dueDate = values.dueDate
  if (values.priority !== task.priority) changes.priority = values.priority
  if (values.projectId !== task.projectId) changes.projectId = values.projectId
  const sameLabels =
    values.labels.length === task.labels.length &&
    values.labels.every((name) => task.labels.some((other) => sameName(name, other)))
  if (!sameLabels) changes.labels = values.labels
  return changes
}

async function taskStillExists(id: string): Promise<boolean> {
  try {
    await unwrap(await api.api.tasks[':id'].$get({ param: { id } }))
    return true
  } catch (error) {
    return !isNotFound(error)
  }
}

export function TaskForm({
  request,
  submit: { pending, run },
  task,
}: {
  request: TaskRequest
  submit: Submit
  task?: Task
}) {
  const projects = useProjects()
  const labelList = useLabels()
  const saved = useSaved(request)
  const gone = useGone(request)

  // What the form started from. A refetch while the dialog is open must not move it.
  const [initial] = useState(task)
  const [title, setTitle] = useState(initial?.title ?? '')
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [priority, setPriority] = useState<Priority>(initial?.priority ?? 'medium')
  const [projectId, setProjectId] = useState(
    initial?.projectId ?? (request.mode === 'create' ? request.projectId : undefined),
  )
  const [labels, setLabels] = useState(initial?.labels ?? [])
  const [draft, setDraft] = useState('')
  const [errors, setErrors] = useState<FormErrors>({})
  const [deleting, setDeleting] = useState(false)
  // Left to the browser: a half-typed date has no value to hold in state.
  const date = useRef<HTMLInputElement>(null)

  const existingLabels = labelList.data?.map((label) => label.name) ?? []
  const inboxId = projects.data?.find((project) => project.isInbox)?.id

  function add(name: string) {
    const result = addLabel(labels, name, existingLabels)
    if ('error' in result) return setErrors((old) => ({ ...old, labels: result.error }))
    setLabels(result.labels)
    setErrors((old) => ({ ...old, labels: undefined }))
    if (name === draft) setDraft('')
  }

  function save(event: FormEvent) {
    event.preventDefault()
    // A name typed but not yet added is meant to be on the task.
    const withDraft = addLabel(labels, draft, existingLabels)
    if ('error' in withDraft) return setErrors({ labels: withDraft.error })
    if (date.current?.validity.badInput) {
      return setErrors({ dueDate: 'Enter a real date written YYYY-MM-DD.' })
    }
    setLabels(withDraft.labels)
    setDraft('')

    const values: Values = {
      title,
      notes,
      dueDate: date.current?.value || null,
      priority,
      projectId,
      labels: withDraft.labels,
    }
    if (initial) update(initial, values)
    else create(values)
  }

  function create(values: Values) {
    const parsed = createTaskInputSchema.safeParse({ ...values, notes: values.notes || null })
    if (!parsed.success) return setErrors(schemaErrors(parsed.error, fieldNames))
    void run(async () => {
      setErrors({})
      try {
        await unwrap(await api.api.tasks.$post({ json: parsed.data }))
        saved()
      } catch (error) {
        // A new task has no id to be missing: it is the project that has gone.
        if (isNotFound(error)) return projectGone(error)
        setErrors(serverErrors(error, fieldNames))
      }
    })
  }

  function update(from: Task, values: Values) {
    const changes = changesTo(from, values)
    if (Object.keys(changes).length === 0) return closeRequest(request)
    const parsed = updateTaskInputSchema.safeParse(changes)
    if (!parsed.success) return setErrors(schemaErrors(parsed.error, fieldNames))
    void run(async () => {
      setErrors({})
      try {
        await unwrap(
          await api.api.tasks[':id'].$patch({ param: { id: from.id }, json: parsed.data }),
        )
        saved()
      } catch (error) {
        if (!isNotFound(error)) return setErrors(serverErrors(error, fieldNames))
        // A move can also fail because the chosen project has gone.
        if (changes.projectId !== undefined && (await taskStillExists(from.id))) {
          return projectGone(error)
        }
        gone('Task')
      }
    })
  }

  function projectGone(error: unknown) {
    setErrors({ projectId: serverErrors(error, fieldNames).form })
    setProjectId(initial?.projectId)
    void projects.refetch()
  }

  async function remove(id: string) {
    try {
      await unwrap(await api.api.tasks[':id'].$delete({ param: { id } }))
    } catch (error) {
      if (isNotFound(error)) return gone('Task')
      throw error
    }
    saved()
  }

  return (
    <form noValidate onSubmit={save}>
      <fieldset disabled={pending} className="flex min-w-0 flex-col gap-3">
        <Field label="Title" error={errors.title}>
          {(control) => (
            <Input
              {...control}
              value={title}
              autoComplete="off"
              // The dialog opened on a loading task, so its first field did not get focus.
              autoFocus={initial !== undefined}
              onChange={(event) => setTitle(event.target.value)}
            />
          )}
        </Field>
        <Field label="Notes" error={errors.notes}>
          {(control) => (
            <textarea
              {...control}
              rows={3}
              value={notes}
              className={cn(controlStyles, 'py-2')}
              onChange={(event) => setNotes(event.target.value)}
            />
          )}
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Due date" error={errors.dueDate}>
            {(control) => (
              <div className="flex gap-1">
                <Input
                  {...control}
                  ref={date}
                  type="date"
                  className="tabular min-w-0 flex-1"
                  defaultValue={initial?.dueDate ?? ''}
                />
                <Button
                  variant="ghost"
                  aria-label="Clear due date"
                  onClick={() => {
                    if (date.current) date.current.value = ''
                  }}
                >
                  Clear
                </Button>
              </div>
            )}
          </Field>
          <Field label="Priority" error={errors.priority}>
            {(control) => (
              <Select
                {...control}
                // A fieldset does not stop this list from opening.
                disabled={pending}
                options={priorityOptions}
                value={priority}
                onValueChange={(value) => setPriority(value as Priority)}
              />
            )}
          </Field>
        </div>
        <Field label="Project" error={errors.projectId}>
          {(control) => (
            <Select
              {...control}
              // The shared list does not cut off a long name by itself.
              className="[&>span:first-child]:min-w-0 [&>span:first-child]:truncate"
              options={(projects.data ?? []).map((item) => ({ value: item.id, label: item.name }))}
              value={projectId ?? inboxId ?? ''}
              disabled={pending || !projects.data}
              onValueChange={setProjectId}
            />
          )}
        </Field>
        {projects.isError && !projects.data && (
          <div role="alert" className="flex items-center gap-2">
            <p className="text-danger">Could not load your projects.</p>
            <Button onClick={() => void projects.refetch()}>Try again</Button>
          </div>
        )}
        <LabelField
          chosen={labels}
          existing={existingLabels}
          draft={draft}
          error={errors.labels}
          onDraftChange={setDraft}
          onAdd={add}
          onRemove={(name) => setLabels(labels.filter((other) => other !== name))}
        />
        <FormError message={errors.form} />
        <div className="mt-1 flex flex-wrap gap-2">
          {initial && (
            <Button variant="ghost" className="text-danger" onClick={() => setDeleting(true)}>
              Delete
            </Button>
          )}
          <Button className="ml-auto" onClick={() => closeRequest(request)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary">
            {initial ? 'Save' : 'Add task'}
          </Button>
        </div>
        {initial && deleting && (
          <ConfirmDialog
            nested
            title={`Delete "${initial.title}"?`}
            description="This cannot be undone."
            confirmLabel="Delete task"
            destructive
            onCancel={() => setDeleting(false)}
            onConfirm={() => remove(initial.id)}
          />
        )}
      </fieldset>
    </form>
  )
}
