import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { limits } from '../../../shared/limits.ts'
import type { RecurrenceRule } from '../../../shared/recurrence.ts'
import { createTaskInputSchema, priorities, updateTaskInputSchema } from '../../../shared/tasks.ts'
import type { Priority, Task, UpdateTaskInput } from '../../../shared/tasks.ts'
import { Button } from '../../components/ui/button.tsx'
import { Input, controlStyles } from '../../components/ui/input.tsx'
import { Select } from '../../components/ui/select.tsx'
import { api, todayParam, unwrap } from '../../lib/api.ts'
import { cn } from '../../lib/cn.ts'
import type { DialogRequest } from '../../lib/dialog-bus.ts'
import { Checklist } from './checklist.tsx'
import { closeRequest, isNotFound, readTask, useGone, useSaved } from './close.ts'
import { ConfirmDialog } from './confirm-dialog.tsx'
import { useLabels, useProjects } from './data.ts'
import { Field, FormError } from './field.tsx'
import { schemaErrors, serverErrors } from './form-errors.ts'
import type { FormErrors } from './form-errors.ts'
import { LabelField } from './label-field.tsx'
import { addLabel, sameName } from './labels.ts'
import { RepeatField, buildRule, initialRepeat, sameRule } from './repeat.tsx'
import type { RepeatState } from './repeat.tsx'
import { TimeoutNotice, useTimeoutRetry } from './retry.tsx'
import type { CheckOutcome } from './retry.tsx'
import type { Submit } from './use-submit.ts'

type TaskRequest = Extract<DialogRequest, { kind: 'task' }>
type CreateValues = ReturnType<typeof createTaskInputSchema.parse>
type UpdateValues = ReturnType<typeof updateTaskInputSchema.parse>

const fieldNames = ['title', 'notes', 'dueDate', 'priority', 'projectId', 'labels', 'recurrence']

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
  recurrence: RecurrenceRule | null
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
  if (!sameRule(values.recurrence, task.recurrence)) changes.recurrence = values.recurrence
  return changes
}

function labelsMatch(actual: string[], wanted: readonly string[]): boolean {
  return (
    actual.length === wanted.length &&
    wanted.every((name) => actual.some((other) => sameName(name, other)))
  )
}

function matchesUpdate(task: Task, changes: UpdateValues): boolean {
  if (changes.title !== undefined && task.title !== changes.title) return false
  if (changes.notes !== undefined && task.notes !== changes.notes) return false
  if (changes.dueDate !== undefined && task.dueDate !== changes.dueDate) return false
  if (changes.priority !== undefined && task.priority !== changes.priority) return false
  if (changes.projectId !== undefined && task.projectId !== changes.projectId) return false
  if (changes.labels !== undefined && !labelsMatch(task.labels, changes.labels)) return false
  if (changes.recurrence !== undefined && !sameRule(task.recurrence, changes.recurrence ?? null)) {
    return false
  }
  return true
}

function matchesCreate(task: Task, input: CreateValues, inboxId: string | undefined): boolean {
  if (task.title !== input.title) return false
  if (task.notes !== (input.notes ?? null)) return false
  if (task.dueDate !== (input.dueDate ?? null)) return false
  if (task.priority !== input.priority) return false
  if (input.projectId !== undefined && task.projectId !== input.projectId) return false
  if (input.projectId === undefined && inboxId !== undefined && task.projectId !== inboxId) {
    return false
  }
  if (!labelsMatch(task.labels, input.labels ?? [])) return false
  return sameRule(task.recurrence, input.recurrence ?? null)
}

async function readTaskList(): Promise<Task[]> {
  return unwrap(await api.api.tasks.$get({ query: { ...todayParam(), status: 'all' } }))
}

async function taskStillExists(id: string): Promise<boolean> {
  try {
    return (await readTask(id)) !== null
  } catch {
    return true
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
  const recovery = useTimeoutRetry()

  // What the form started from. A refetch while the dialog is open must not move it.
  const [initial] = useState(task)
  const [title, setTitle] = useState(initial?.title ?? '')
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [priority, setPriority] = useState<Priority>(initial?.priority ?? 'medium')
  const [projectId, setProjectId] = useState(
    initial?.projectId ?? (request.mode === 'create' ? request.projectId : undefined),
  )
  const [labels, setLabels] = useState(initial?.labels ?? [])
  const [repeat, setRepeat] = useState<RepeatState>(() =>
    initialRepeat(initial?.recurrence ?? null),
  )
  const [hasDueDate, setHasDueDate] = useState(Boolean(initial?.dueDate))
  const [draft, setDraft] = useState('')
  const [errors, setErrors] = useState<FormErrors>({})
  const [deleting, setDeleting] = useState(false)
  // Left to the browser: a half-typed date has no value to hold in state.
  const date = useRef<HTMLInputElement>(null)

  const existingLabels = labelList.data?.map((label) => label.name) ?? []
  const inboxId = projects.data?.find((project) => project.isInbox)?.id
  const locked = pending || recovery.active
  const disabled = locked || recovery.busy

  function clearRepeat() {
    setRepeat(initialRepeat(null))
    setErrors((old) => ({ ...old, recurrence: undefined }))
  }

  function changeRepeat(next: RepeatState) {
    if (next.kind !== repeat.kind) setErrors((old) => ({ ...old, recurrence: undefined }))
    setRepeat(next)
  }

  function add(name: string) {
    const result = addLabel(labels, name, existingLabels)
    if ('error' in result) return setErrors((old) => ({ ...old, labels: result.error }))
    setLabels(result.labels)
    setErrors((old) => ({ ...old, labels: undefined }))
    if (name === draft) setDraft('')
  }

  function save(event: FormEvent) {
    event.preventDefault()
    if (recovery.active || recovery.busy) return
    // A name typed but not yet added is meant to be on the task.
    const withDraft = addLabel(labels, draft, existingLabels)
    if ('error' in withDraft) return setErrors({ labels: withDraft.error })
    if (date.current?.validity.badInput) {
      return setErrors({ dueDate: 'Enter a real date written YYYY-MM-DD.' })
    }
    setLabels(withDraft.labels)
    setDraft('')

    const dueDate = date.current?.value || null
    let recurrence: RecurrenceRule | null = null
    if (dueDate !== null) {
      const built = buildRule(repeat)
      if ('error' in built) return setErrors({ recurrence: built.error })
      recurrence = built.rule
    }
    const values: Values = {
      title,
      notes,
      dueDate,
      priority,
      projectId,
      labels: withDraft.labels,
      recurrence,
    }
    if (initial) update(initial, values)
    else create(values)
  }

  function create(values: Values) {
    const parsed = createTaskInputSchema.safeParse({
      title: values.title,
      notes: values.notes || null,
      dueDate: values.dueDate,
      priority: values.priority,
      projectId: values.projectId,
      labels: values.labels,
      ...(values.recurrence === null ? {} : { recurrence: values.recurrence }),
    })
    if (!parsed.success) return setErrors(schemaErrors(parsed.error, fieldNames))
    const send = async () => {
      await unwrap(await api.api.tasks.$post({ json: parsed.data }))
      saved()
    }
    const fail = (error: unknown) => {
      // A new task has no id to be missing: it is the project that has gone.
      if (isNotFound(error)) return projectGone(error)
      setErrors(serverErrors(error, fieldNames))
    }
    void run(async () => {
      setErrors({})
      let beforeIds: Set<string> | null = null
      try {
        const tasks = await readTaskList()
        beforeIds = new Set(
          tasks.filter((item) => matchesCreate(item, parsed.data, inboxId)).map((item) => item.id),
        )
      } catch {
        // Without the list read before saving, a later check cannot tell a new task from an old one.
      }
      try {
        await send()
      } catch (error) {
        const seen = beforeIds
        const plan =
          seen === null
            ? {
                applied: () => saved(),
                resubmit: send,
                failed: fail,
              }
            : {
                check: async (): Promise<CheckOutcome> => {
                  const tasks = await readTaskList()
                  return tasks.some(
                    (item) => matchesCreate(item, parsed.data, inboxId) && !seen.has(item.id),
                  )
                    ? 'applied'
                    : 'not-applied'
                },
                applied: () => saved(),
                resubmit: send,
                failed: fail,
              }
        if (recovery.catchWrite(error, plan)) return
        fail(error)
      }
    })
  }

  function update(from: Task, values: Values) {
    const changes = changesTo(from, values)
    if (Object.keys(changes).length === 0) return closeRequest(request)
    const parsed = updateTaskInputSchema.safeParse(changes)
    if (!parsed.success) return setErrors(schemaErrors(parsed.error, fieldNames))
    const send = async () => {
      await unwrap(await api.api.tasks[':id'].$patch({ param: { id: from.id }, json: parsed.data }))
      saved()
    }
    const fail = async (error: unknown) => {
      if (!isNotFound(error)) return setErrors(serverErrors(error, fieldNames))
      // A move can also fail because the chosen project has gone.
      if (parsed.data.projectId !== undefined && (await taskStillExists(from.id))) {
        return projectGone(error)
      }
      gone('Task')
    }
    void run(async () => {
      setErrors({})
      try {
        await send()
      } catch (error) {
        const plan = {
          check: async (): Promise<CheckOutcome> => {
            const current = await readTask(from.id)
            if (!current) {
              gone('Task')
              return 'handled'
            }
            return matchesUpdate(current, parsed.data) ? 'applied' : 'not-applied'
          },
          applied: () => saved(),
          resubmit: send,
          failed: fail,
        }
        if (recovery.catchWrite(error, plan)) return
        await fail(error)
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
      <fieldset disabled={locked} className="flex min-w-0 flex-col gap-3">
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
                  onChange={(event) => {
                    const next = event.target.value
                    setHasDueDate(next !== '')
                    if (next === '') clearRepeat()
                  }}
                />
                <Button
                  variant="ghost"
                  aria-label="Clear due date"
                  onClick={() => {
                    if (date.current) date.current.value = ''
                    setHasDueDate(false)
                    clearRepeat()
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
                disabled={locked}
                options={priorityOptions}
                value={priority}
                onValueChange={(value) => setPriority(value as Priority)}
              />
            )}
          </Field>
        </div>
        <RepeatField
          state={repeat}
          onChange={changeRepeat}
          hasDueDate={hasDueDate}
          disabled={locked}
          error={errors.recurrence}
        />
        <Field label="Project" error={errors.projectId}>
          {(control) => (
            <Select
              {...control}
              // The shared list does not cut off a long name by itself.
              className="[&>span:first-child]:min-w-0 [&>span:first-child]:truncate"
              options={(projects.data ?? []).map((item) => ({ value: item.id, label: item.name }))}
              value={projectId ?? inboxId ?? ''}
              disabled={locked || !projects.data}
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
        {initial ? (
          <Checklist taskId={initial.id} onGone={() => gone('Task')} />
        ) : (
          <div className="flex min-w-0 flex-col gap-1">
            <h3 className="font-display text-[0.95rem] text-fg-muted italic">Checklist</h3>
            <p className="text-xs text-fg-muted">
              Save the task, then add up to {limits.subtasksPerTask} checklist items of 1 to{' '}
              {limits.subtaskTitle.max} characters.
            </p>
          </div>
        )}
      </fieldset>
      <TimeoutNotice
        recovery={recovery}
        resubmitLabel={initial ? 'Save again' : 'Add task again'}
        what="saved"
      />
      <FormError message={errors.form} />
      <div className="mt-1 flex flex-wrap gap-2">
        {initial && (
          <Button
            variant="ghost"
            className="text-danger"
            disabled={disabled}
            onClick={() => setDeleting(true)}
          >
            Delete
          </Button>
        )}
        <Button
          className="ml-auto"
          disabled={pending || recovery.busy}
          onClick={() => closeRequest(request)}
        >
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={disabled}>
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
          check={async () => {
            const current = await readTask(initial.id)
            return current ? 'not-applied' : 'applied'
          }}
          onApplied={() => saved()}
        />
      )}
    </form>
  )
}
