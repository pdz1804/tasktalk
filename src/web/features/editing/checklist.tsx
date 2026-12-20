import { useQueryClient } from '@tanstack/react-query'
import { Pencil, Trash2 } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { limits } from '../../../shared/limits.ts'
import { createSubtaskInputSchema, updateSubtaskInputSchema } from '../../../shared/subtasks.ts'
import type { Subtask } from '../../../shared/subtasks.ts'
import { Button } from '../../components/ui/button.tsx'
import { Checkbox } from '../../components/ui/checkbox.tsx'
import { Input } from '../../components/ui/input.tsx'
import { api, unwrap } from '../../lib/api.ts'
import { cn } from '../../lib/cn.ts'
import { queryKeys } from '../../lib/query.ts'
import { isNotFound, readTask } from './close.ts'
import { subtasksKey, useSubtasks } from './data.ts'
import { messageOf } from './form-errors.ts'
import { TimeoutNotice, useTimeoutRetry } from './retry.tsx'
import type { CheckOutcome, TimeoutPlan } from './retry.tsx'
import { useSubmit } from './use-submit.ts'

type RecoveryKind = 'added' | 'renamed' | 'ticked' | 'deleted'

const resubmitLabels: Record<RecoveryKind, string> = {
  added: 'Add item again',
  renamed: 'Rename again',
  ticked: 'Save tick again',
  deleted: 'Delete item again',
}

async function readSubtasks(taskId: string): Promise<Subtask[]> {
  return unwrap(await api.api.tasks[':taskId'].subtasks.$get({ param: { taskId } }))
}

export function Checklist({ taskId, onGone }: { taskId: string; onGone?: () => void }) {
  const query = useSubtasks(taskId)
  const client = useQueryClient()
  const { pending, run } = useSubmit()
  const recovery = useTimeoutRetry()
  const baseId = useId()
  const addInput = useRef<HTMLInputElement>(null)
  const checkboxes = useRef(new Map<string, HTMLElement>())
  // The item whose control should take focus after an item or its edit form disappears; null for
  // the add input, undefined when nothing needs focus.
  const focusAfter = useRef<string | null | undefined>(undefined)
  const [draft, setDraft] = useState('')
  const [addError, setAddError] = useState<string>()
  const [writeError, setWriteError] = useState<string>()
  const [recoveryKind, setRecoveryKind] = useState<RecoveryKind>('added')
  const [editingId, setEditingId] = useState<string>()
  const [editDraft, setEditDraft] = useState('')
  const [editError, setEditError] = useState<string>()

  const items = query.data ?? []
  const atLimit = items.length >= limits.subtasksPerTask
  const locked = pending || recovery.active
  const disabled = locked || recovery.busy

  useEffect(() => {
    const target = focusAfter.current
    if (target === undefined) return
    focusAfter.current = undefined
    const control = target === null ? undefined : checkboxes.current.get(target)
    if (control && !control.hasAttribute('disabled')) {
      control.focus({ preventScroll: true })
      return
    }
    addInput.current?.focus({ preventScroll: true })
  }, [query.data, editingId])

  function nextItemId(id: string): string | null {
    const current = cache()
    const index = current.findIndex((item) => item.id === id)
    return (index === -1 ? undefined : current[index + 1]?.id) ?? null
  }

  function setItems(next: Subtask[]): void {
    client.setQueryData(subtasksKey(taskId), next)
    // The task list shows each checklist's count, and it was read before this change.
    void client.invalidateQueries({ queryKey: [...queryKeys.tasks.all, 'list'] })
  }

  function cache(): Subtask[] {
    return client.getQueryData<Subtask[]>(subtasksKey(taskId)) ?? []
  }

  async function reportWriteError(error: unknown): Promise<void> {
    if (isNotFound(error)) {
      let parentExists: boolean | undefined
      try {
        parentExists = (await readTask(taskId)) !== null
      } catch {
        // The check itself failed; refresh the checklist and show the original message.
      }
      if (parentExists === false) {
        onGone?.()
        return
      }
      void query.refetch()
    }
    setWriteError(messageOf(error))
  }

  function planFor(
    checkApplied: (fetched: Subtask[], before: Subtask[]) => boolean,
    onApplied: (fetched: Subtask[]) => void,
    resubmit: () => Promise<void>,
  ): TimeoutPlan {
    const before = cache()
    let fetchedApplied: Subtask[] | undefined
    return {
      check: async (): Promise<CheckOutcome> => {
        let fetched: Subtask[]
        try {
          fetched = await readSubtasks(taskId)
        } catch (error) {
          if (isNotFound(error)) {
            onGone?.()
            return 'handled'
          }
          throw error
        }
        if (checkApplied(fetched, before)) {
          fetchedApplied = fetched
          return 'applied'
        }
        return 'not-applied'
      },
      applied: () => {
        if (!fetchedApplied) return
        setItems(fetchedApplied)
        onApplied(fetchedApplied)
      },
      resubmit: async () => {
        await resubmit()
        setWriteError(undefined)
      },
      failed: reportWriteError,
    }
  }

  function catchTimeout(kind: RecoveryKind, error: unknown, plan: TimeoutPlan): boolean {
    if (!recovery.catchWrite(error, plan)) return false
    setRecoveryKind(kind)
    return true
  }

  function add() {
    if (recovery.active || locked) return
    const parsed = createSubtaskInputSchema.safeParse({ title: draft })
    if (!parsed.success) {
      return setAddError(parsed.error.issues[0]?.message ?? 'Enter a title.')
    }
    if (items.length >= limits.subtasksPerTask) {
      return setAddError(`A task can have at most ${limits.subtasksPerTask} checklist items.`)
    }
    const title = parsed.data.title
    setAddError(undefined)
    setWriteError(undefined)
    void run(async () => {
      try {
        const item = await unwrap(
          await api.api.tasks[':taskId'].subtasks.$post({
            param: { taskId },
            json: { title },
          }),
        )
        setItems([...cache(), item])
        setDraft('')
      } catch (error) {
        const plan = planFor(
          (fetched, before) =>
            fetched.some(
              (item) => item.title === title && !before.some((old) => old.id === item.id),
            ),
          () => {
            setDraft('')
            setAddError(undefined)
          },
          async () => {
            const item = await unwrap(
              await api.api.tasks[':taskId'].subtasks.$post({
                param: { taskId },
                json: { title },
              }),
            )
            setItems([...cache(), item])
            setDraft('')
            addInput.current?.focus({ preventScroll: true })
          },
        )
        if (catchTimeout('added', error, plan)) return
        await reportWriteError(error)
      }
    })
  }

  function startRename(item: Subtask) {
    setEditingId(item.id)
    setEditDraft(item.title)
    setEditError(undefined)
  }

  function cancelRename() {
    if (editingId !== undefined) focusAfter.current = nextItemId(editingId)
    setEditingId(undefined)
    setEditError(undefined)
  }

  function saveRename(item: Subtask) {
    if (recovery.active || locked) return
    const parsed = updateSubtaskInputSchema.safeParse({ title: editDraft })
    if (!parsed.success) {
      return setEditError(parsed.error.issues[0]?.message ?? 'Enter a title.')
    }
    const title = parsed.data.title ?? ''
    if (title === item.title) return cancelRename()
    setEditError(undefined)
    setWriteError(undefined)
    const param = { taskId, subtaskId: item.id }
    const update = (next: Subtask) =>
      setItems(cache().map((current) => (current.id === item.id ? next : current)))
    void run(async () => {
      try {
        const updated = await unwrap(
          await api.api.tasks[':taskId'].subtasks[':subtaskId'].$patch({
            param,
            json: { title },
          }),
        )
        update(updated)
        cancelRename()
      } catch (error) {
        const plan = planFor(
          (fetched) => fetched.some((current) => current.id === item.id && current.title === title),
          () => cancelRename(),
          async () => {
            const updated = await unwrap(
              await api.api.tasks[':taskId'].subtasks[':subtaskId'].$patch({
                param,
                json: { title },
              }),
            )
            update(updated)
            cancelRename()
          },
        )
        if (catchTimeout('renamed', error, plan)) return
        await reportWriteError(error)
      }
    })
  }

  function turn(item: Subtask, done: boolean) {
    if (recovery.active || locked || item.done === done) return
    setWriteError(undefined)
    const param = { taskId, subtaskId: item.id }
    const update = (next: Subtask) =>
      setItems(cache().map((current) => (current.id === item.id ? next : current)))
    void run(async () => {
      try {
        const updated = await unwrap(
          await api.api.tasks[':taskId'].subtasks[':subtaskId'].$patch({
            param,
            json: { done },
          }),
        )
        update(updated)
      } catch (error) {
        const plan = planFor(
          (fetched) => fetched.some((current) => current.id === item.id && current.done === done),
          () => {},
          async () => {
            const updated = await unwrap(
              await api.api.tasks[':taskId'].subtasks[':subtaskId'].$patch({
                param,
                json: { done },
              }),
            )
            update(updated)
          },
        )
        if (catchTimeout('ticked', error, plan)) return
        await reportWriteError(error)
      }
    })
  }

  function remove(item: Subtask) {
    if (recovery.active || locked) return
    setWriteError(undefined)
    const param = { taskId, subtaskId: item.id }
    const next = nextItemId(item.id)
    const drop = () => {
      focusAfter.current = next
      setItems(cache().filter((current) => current.id !== item.id))
    }
    void run(async () => {
      try {
        await unwrap(await api.api.tasks[':taskId'].subtasks[':subtaskId'].$delete({ param }))
        drop()
      } catch (error) {
        const plan = planFor(
          (fetched) => !fetched.some((current) => current.id === item.id),
          () => {
            focusAfter.current = next
          },
          async () => {
            await unwrap(await api.api.tasks[':taskId'].subtasks[':subtaskId'].$delete({ param }))
            drop()
          },
        )
        if (catchTimeout('deleted', error, plan)) return
        await reportWriteError(error)
      }
    })
  }

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-display text-[0.95rem] text-fg-muted italic">Checklist</h3>
        <span className="text-xs text-fg-muted tabular">
          {items.length} of {limits.subtasksPerTask} items
        </span>
      </div>
      <p className="text-xs text-fg-muted">
        Up to {limits.subtasksPerTask} items of 1 to {limits.subtaskTitle.max} characters.
      </p>
      {query.isPending ? (
        <p role="status" className="text-sm text-fg-muted">
          Loading checklist...
        </p>
      ) : query.isError && !query.data ? (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          <p className="min-w-0 flex-1 text-danger">
            Could not load the checklist. {messageOf(query.error)}
          </p>
          <Button onClick={() => void query.refetch()}>Try again</Button>
        </div>
      ) : (
        <>
          {items.length > 0 && (
            <ul aria-label="Checklist items" className="flex min-w-0 flex-col gap-1">
              {items.map((item) => {
                const checkboxId = `${baseId}-item-${item.id}`
                const editErrorId = `${baseId}-edit-error-${item.id}`
                const editing = editingId === item.id
                return (
                  <li key={item.id} className="flex min-w-0 items-center gap-1.5">
                    <Checkbox
                      ref={(node) => {
                        if (node) checkboxes.current.set(item.id, node)
                        else checkboxes.current.delete(item.id)
                      }}
                      id={checkboxId}
                      checked={item.done}
                      disabled={disabled}
                      aria-label={editing ? item.title : undefined}
                      onCheckedChange={(checked) => turn(item, checked === true)}
                    />
                    {editing ? (
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <Input
                          aria-label={`New title for ${item.title}`}
                          value={editDraft}
                          autoFocus
                          disabled={disabled}
                          aria-invalid={editError !== undefined}
                          aria-describedby={editError === undefined ? undefined : editErrorId}
                          onChange={(event) => setEditDraft(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              event.preventDefault()
                              saveRename(item)
                            }
                          }}
                        />
                        {editError !== undefined && (
                          <p id={editErrorId} role="alert" className="text-xs text-danger">
                            {editError}
                          </p>
                        )}
                        <div className="flex gap-1">
                          <Button
                            variant="secondary"
                            disabled={disabled}
                            onClick={() => saveRename(item)}
                          >
                            Save new title
                          </Button>
                          <Button variant="ghost" disabled={disabled} onClick={cancelRename}>
                            Cancel rename
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <label
                          htmlFor={checkboxId}
                          className={cn(
                            'min-w-0 flex-1 break-words text-sm',
                            item.done && 'text-fg-muted line-through',
                          )}
                        >
                          {item.title}
                        </label>
                        <Button
                          variant="ghost"
                          size="icon"
                          disabled={disabled}
                          aria-label={`Rename ${item.title}`}
                          onClick={() => startRename(item)}
                        >
                          <Pencil className="size-4" aria-hidden />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-danger"
                          disabled={disabled}
                          aria-label={`Delete ${item.title}`}
                          onClick={() => remove(item)}
                        >
                          <Trash2 className="size-4" aria-hidden />
                        </Button>
                      </>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          <fieldset disabled={disabled} className="mt-1 flex min-w-0 flex-col gap-1">
            <div className="flex gap-2">
              <Input
                ref={addInput}
                aria-label="New checklist item"
                value={draft}
                autoComplete="off"
                placeholder="Add a checklist item"
                disabled={disabled || atLimit}
                aria-invalid={addError !== undefined}
                aria-describedby={addError === undefined ? undefined : `${baseId}-add-error`}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return
                  event.preventDefault()
                  add()
                }}
              />
              <Button disabled={disabled || atLimit} onClick={add}>
                Add item
              </Button>
            </div>
            {atLimit && (
              <p className="text-xs text-fg-muted">
                You have reached the limit of {limits.subtasksPerTask} checklist items.
              </p>
            )}
            {addError !== undefined && (
              <p id={`${baseId}-add-error`} role="alert" className="text-danger">
                {addError}
              </p>
            )}
          </fieldset>
          {writeError !== undefined && (
            <p role="alert" className="text-danger">
              {writeError}
            </p>
          )}
        </>
      )}
      <TimeoutNotice
        recovery={recovery}
        resubmitLabel={resubmitLabels[recoveryKind]}
        what={recoveryKind === 'deleted' ? 'deleted' : 'saved'}
      />
    </div>
  )
}
