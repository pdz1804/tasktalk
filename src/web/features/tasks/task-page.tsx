import { useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { isValidDate } from '../../../shared/dates.ts'
import { limits } from '../../../shared/limits.ts'
import type { BulkTaskInput, ListTasksQuery, Priority } from '../../../shared/tasks.ts'
import { EmptyState, ErrorState } from '../../components/empty-state.tsx'
import {
  taskDropTargetId,
  useDroppable,
  useTaskDrag,
  useTaskDropHandler,
} from '../../components/shell/app-shell.tsx'
import type { TaskDropTarget } from '../../components/shell/app-shell.tsx'
import { Button } from '../../components/ui/button.tsx'
import { Dialog, DialogContent } from '../../components/ui/dialog.tsx'
import { Input } from '../../components/ui/input.tsx'
import { Select } from '../../components/ui/select.tsx'
import { Skeleton } from '../../components/ui/skeleton.tsx'
import { ApiError } from '../../lib/api.ts'
import { cn } from '../../lib/cn.ts'
import { dialogBus } from '../../lib/dialog-bus.ts'
import { highlightStore } from '../../lib/highlight.ts'
import { invalidateAll } from '../../lib/query.ts'
import { useMediaQuery } from '../../lib/use-media-query.ts'
import { FilterBar } from './filter-bar.tsx'
import { isFiltering, noFilters } from './filters.ts'
import type { Filters } from './filters.ts'
import { groupTasks } from './grouping.ts'
import {
  checkBulkApplied,
  isNotFound,
  isTimeout,
  messageOf,
  moveInput,
  reportNotFound,
  sendBulk,
} from './mutations.ts'
import { priorityOptions } from './priority.ts'
import { QuickAdd } from './quick-add.tsx'
import { useLabels, useProjects, useTaskCounts, useTaskList } from './queries.ts'
import { RecoveryNotice } from './recovery.tsx'
import type { RecoveryPhase } from './recovery.tsx'
import { TaskRow } from './task-row.tsx'
import { TodayProgress } from './today-progress.tsx'
import { revealOf } from './reveal.ts'
import { useKeepFocus } from './use-keep-focus.ts'
import { useTimeZone, useToday } from './use-today.ts'
import { viewPaths } from './views.ts'
import type { ViewSpec } from './views.ts'

const SEARCH_DELAY_MS = 200

/** The search text once typing pauses; clearing it takes effect at once. */
function useSettled(text: string): string {
  const [settled, setSettled] = useState(text)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), text ? SEARCH_DELAY_MS : 0)
    return () => clearTimeout(timer)
  }, [text])
  return settled
}

const emptyViews = {
  inbox: { title: 'Your Inbox is empty', description: 'Add your first task.' },
  today: { title: 'Nothing due today', description: 'Add a task and give it a due date.' },
  upcoming: { title: 'Nothing coming up', description: 'Add a task with a later due date.' },
  project: { title: 'No tasks in this project', description: 'Add your first task here.' },
  label: {
    title: 'No open tasks with this label',
    description: 'Add a task and give it this label.',
  },
}

function addTask(spec: ViewSpec): void {
  dialogBus.open({
    kind: 'task',
    mode: 'create',
    ...(spec.view === 'project' ? { projectId: spec.projectId } : {}),
  })
}

/** The shape of rows on their way: a box, a title and the line under it. */
function ListSkeleton() {
  return (
    <div role="status" aria-label="Loading tasks" className="flex flex-col pt-2">
      {['w-3/5', 'w-2/5', 'w-3/4', 'w-1/2'].map((width) => (
        <div key={width} className="flex gap-4 border-b border-line px-3 py-4">
          <Skeleton className="size-5 shrink-0" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className={cn('h-4', width)} />
            <Skeleton className="h-2.5 w-1/4" />
          </div>
        </div>
      ))}
    </div>
  )
}

function Missing({ what }: { what: 'Project' | 'Label' }) {
  return (
    <EmptyState
      heading="h1"
      title={`${what} not found`}
      description="It may have been deleted."
      action={
        <Button asChild variant="secondary">
          <Link to={viewPaths.inbox}>Go to the Inbox</Link>
        </Button>
      }
    />
  )
}

function DropTarget({ target, label }: { target: TaskDropTarget; label: string }) {
  const { setNodeRef, isOver } = useDroppable({
    id: taskDropTargetId(target, 'list'),
    data: { label },
  })
  return (
    <span
      ref={setNodeRef}
      data-drop-target={target.kind === 'today' ? 'today' : `project-${target.projectId}`}
      className={cn(
        'inline-flex h-10 shrink-0 items-center justify-center rounded-control border border-control bg-raised px-4 text-base font-semibold whitespace-nowrap select-none md:h-8 md:px-3 md:text-sm',
        isOver && 'bg-accent-soft ring-2 ring-accent',
      )}
    >
      {label}
    </span>
  )
}

type BulkRecovery = {
  input: BulkTaskInput
  phase: RecoveryPhase
}

/** One view: its heading, the filters and the grouped rows. Mounted anew for every view. */
export function TaskPage({ spec }: { spec: ViewSpec }) {
  const today = useToday()
  const timeZone = useTimeZone()
  const client = useQueryClient()
  const counts = useTaskCounts(today, timeZone)
  const wide = useMediaQuery('(min-width: 48rem)')
  const { activeTaskId } = useTaskDrag()
  const heading = useRef<HTMLHeadingElement>(null)
  const keepFocus = useKeepFocus(heading)
  // Opened to show one task: nothing may filter it out, and it is flashed once it is listed.
  const location = useLocation()
  const reveal = revealOf(location.state)
  const revealed = () => ({ ...noFilters, status: reveal?.status ?? noFilters.status })
  const [filters, setFilters] = useState<Filters>(revealed)
  const [entry, setEntry] = useState(location.key)
  if (entry !== location.key) {
    setEntry(location.key)
    if (reveal) setFilters(revealed())
  }
  const search = useSettled(filters.q.trim())
  const projects = useProjects()
  const labels = useLabels()

  const projectName =
    spec.view === 'project'
      ? projects.data?.find((project) => project.id === spec.projectId)?.name
      : undefined
  const labelName =
    spec.view === 'label'
      ? labels.data?.find((label) => label.id === spec.labelId)?.name
      : undefined

  const applied: Filters = { ...filters, q: search }
  const params: ListTasksQuery = {
    view: spec.view,
    today,
    status: applied.status,
    ...(applied.priority === 'any' ? {} : { priority: applied.priority }),
    ...(applied.q ? { q: applied.q } : {}),
    ...(spec.view === 'project' ? { projectId: spec.projectId } : {}),
    ...(labelName === undefined ? {} : { label: labelName }),
  }
  // A label view cannot ask for its tasks until the labels have said what it is called.
  const list = useTaskList(params, spec.view !== 'label' || labelName !== undefined)

  const [bulkMode, setBulkMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const selectAnchor = useRef<string | null>(null)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [bulkError, setBulkError] = useState<string>()
  const [recovery, setRecovery] = useState<BulkRecovery>()
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [bulkDue, setBulkDue] = useState('')
  const [bulkProjectPick, setBulkProjectPick] = useState<string>()
  const [bulkPriorityPick, setBulkPriorityPick] = useState<Priority>()
  const deleteTrigger = useRef<HTMLButtonElement>(null)
  const selectAllRef = useRef<() => void>(() => {})

  useTaskDropHandler((taskId, target) => {
    void runBulk(moveInput([taskId], target, today))
  })

  useEffect(() => {
    if (!bulkMode) return
    const onKey = (event: KeyboardEvent) => {
      if (event.shiftKey || !(event.ctrlKey || event.metaKey)) return
      if (event.key.toLowerCase() !== 'a') return
      const target = event.target
      if (target instanceof HTMLElement) {
        if (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return
        if (target.closest('[role="dialog"]')) return
      }
      event.preventDefault()
      selectAllRef.current()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [bulkMode])

  const flashed = useRef<string>(undefined)
  const listed = list.data?.some((task) => task.id === reveal?.taskId) === true
  useEffect(() => {
    if (!reveal || !listed || flashed.current === location.key) return
    flashed.current = location.key
    highlightStore.highlight(reveal.taskId)
  }, [reveal, listed, location.key])

  const gone = list.error instanceof ApiError && list.error.code === 'NOT_FOUND'
  if (spec.view === 'project' && gone) return <Missing what="Project" />
  if (spec.view === 'label' && labels.data && labelName === undefined) {
    return <Missing what="Label" />
  }

  const title = {
    inbox: 'Inbox',
    today: 'Today',
    upcoming: 'Upcoming',
    project: projectName ?? 'Project',
    label: labelName === undefined ? 'Label' : `Label: ${labelName}`,
  }[spec.view]

  const labelsFailed = spec.view === 'label' && !labels.data ? labels.error : null
  const failure = list.error ?? labelsFailed
  const retry = () => void (labelsFailed ? labels.refetch() : list.refetch())
  const tasks = list.data
  const filtering = isFiltering(applied)
  const groups = tasks ? groupTasks(tasks, spec.view, today) : []
  const orderedIds = groups.flatMap((group) => group.tasks.map((task) => task.id))
  const visibleIds = new Set(orderedIds)
  const selectedTaskIds = selectedIds
    .filter((id) => visibleIds.has(id))
    .slice(0, limits.tasksPerBulkAction)
  const selectedSet = new Set(selectedTaskIds)
  const bulkLocked = bulkBusy || recovery !== undefined

  function resetBulkPicks() {
    setBulkDue('')
    setBulkProjectPick(undefined)
    setBulkPriorityPick(undefined)
  }

  function finishBulk() {
    setSelectedIds([])
    selectAnchor.current = null
    resetBulkPicks()
    setDeleteOpen(false)
    setRecovery(undefined)
    setBulkError(undefined)
  }

  async function runBulk(input: BulkTaskInput): Promise<boolean> {
    if (bulkBusy) return false
    setBulkBusy(true)
    setBulkError(undefined)
    setRecovery(undefined)
    try {
      await sendBulk(input)
      finishBulk()
      void invalidateAll(client)
      return true
    } catch (error) {
      if (isNotFound(error)) {
        reportNotFound(client)
        setDeleteOpen(false)
        setRecovery(undefined)
        return false
      }
      if (isTimeout(error)) {
        setRecovery({ input, phase: 'unknown' })
        return false
      }
      setBulkProjectPick(undefined)
      setBulkPriorityPick(undefined)
      setBulkError(messageOf(error))
      return false
    } finally {
      setBulkBusy(false)
    }
  }

  async function retryBulk() {
    const current = recovery
    if (!current) return
    setRecovery({ ...current, phase: 'checking' })
    try {
      if (await checkBulkApplied(today, current.input)) {
        finishBulk()
        void invalidateAll(client)
      } else {
        setRecovery({ ...current, phase: 'not-applied' })
      }
    } catch {
      setRecovery({ ...current, phase: 'check-failed' })
    }
  }

  function handleSelect(taskId: string, checked: boolean, shift: boolean) {
    const update = (add: readonly string[]) => {
      setSelectedIds((previous) => {
        const next = new Set(previous.filter((id) => visibleIds.has(id)))
        if (checked) {
          for (const id of add) {
            if (next.size >= limits.tasksPerBulkAction) break
            next.add(id)
          }
        } else {
          for (const id of add) next.delete(id)
        }
        return orderedIds.filter((id) => next.has(id))
      })
    }
    if (shift && selectAnchor.current && visibleIds.has(selectAnchor.current)) {
      const from = orderedIds.indexOf(selectAnchor.current)
      const to = orderedIds.indexOf(taskId)
      if (from >= 0 && to >= 0) {
        const range = orderedIds.slice(Math.min(from, to), Math.max(from, to) + 1)
        update(range)
        return
      }
    }
    selectAnchor.current = taskId
    update([taskId])
  }

  function selectAll() {
    setSelectedIds(orderedIds.slice(0, limits.tasksPerBulkAction))
    selectAnchor.current = orderedIds[0] ?? null
  }
  selectAllRef.current = selectAll

  function toggleBulk() {
    if (bulkBusy || recovery !== undefined) return
    if (!bulkMode) {
      setBulkMode(true)
      return
    }
    setBulkMode(false)
    setSelectedIds([])
    selectAnchor.current = null
    resetBulkPicks()
    setBulkError(undefined)
  }

  const bulkRecoveryNotice = recovery && (
    <RecoveryNotice
      state={recovery}
      className="text-sm"
      onTryAgain={() => void retryBulk()}
      onResubmit={() => {
        if (recovery) void runBulk(recovery.input)
      }}
      onDismiss={() => {
        setRecovery(undefined)
        setBulkError(undefined)
        void invalidateAll(client)
      }}
    />
  )

  const bulkErrorNotice = bulkError && (
    <p role="alert" className="text-sm text-danger">
      {bulkError}
    </p>
  )

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 p-3 md:p-5">
      <div className="flex flex-wrap items-end justify-between gap-2 border-b border-fg pb-2">
        <h1
          ref={heading}
          tabIndex={-1}
          className="min-w-0 font-display text-3xl leading-tight font-medium tracking-tight break-words md:text-[2.3rem]"
        >
          {title}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          {spec.view === 'today' && counts.data && (
            <TodayProgress
              done={counts.data.doneToday}
              total={counts.data.doneToday + counts.data.today}
            />
          )}
          <Button variant="secondary" onClick={toggleBulk} disabled={bulkLocked}>
            {bulkMode ? 'Done selecting' : 'Select'}
          </Button>
          <Button variant="primary" onClick={() => addTask(spec)}>
            <Plus className="size-4" aria-hidden />
            Add task
          </Button>
        </div>
      </div>

      <QuickAdd
        projects={projects.data ?? []}
        defaultProjectId={spec.view === 'project' ? spec.projectId : undefined}
      />

      <FilterBar filters={filters} onChange={setFilters} />

      {bulkMode && (
        <div
          role="toolbar"
          aria-label="Bulk actions"
          className="flex flex-wrap items-center gap-2 rounded-panel border border-line bg-panel p-2"
        >
          <span aria-live="polite" className="text-sm font-semibold">
            {selectedTaskIds.length} selected
          </span>
          <Button
            variant="secondary"
            disabled={selectedTaskIds.length === 0 || bulkLocked}
            onClick={() => void runBulk({ action: 'complete', taskIds: selectedTaskIds })}
          >
            Complete
          </Button>
          <Button
            variant="secondary"
            disabled={selectedTaskIds.length === 0 || bulkLocked}
            onClick={() => void runBulk({ action: 'reopen', taskIds: selectedTaskIds })}
          >
            Reopen
          </Button>
          <Select
            aria-label="Move selected to"
            // Radix drops a class on its value span, so shortening it is done from the trigger.
            className="w-auto max-w-40 [&>span:first-child]:min-w-0 [&>span:first-child]:truncate"
            placeholder="Move to"
            options={(projects.data ?? []).map((project) => ({
              value: project.id,
              label: project.name,
            }))}
            value={bulkProjectPick}
            disabled={selectedTaskIds.length === 0 || bulkLocked}
            onValueChange={(value) => {
              setBulkProjectPick(value)
              void runBulk({ action: 'move', taskIds: selectedTaskIds, projectId: value })
            }}
          />
          <Select
            aria-label="Set priority for selected"
            className="w-auto"
            placeholder="Set priority"
            options={priorityOptions}
            value={bulkPriorityPick}
            disabled={selectedTaskIds.length === 0 || bulkLocked}
            onValueChange={(value) => {
              setBulkPriorityPick(value as Priority)
              void runBulk({
                action: 'setPriority',
                taskIds: selectedTaskIds,
                priority: value as Priority,
              })
            }}
          />
          <Input
            type="date"
            aria-label="Bulk due date"
            className="w-auto"
            value={bulkDue}
            disabled={selectedTaskIds.length === 0 || bulkLocked}
            onChange={(event) => setBulkDue(event.target.value)}
          />
          <Button
            variant="secondary"
            disabled={selectedTaskIds.length === 0 || bulkLocked || !isValidDate(bulkDue)}
            onClick={() =>
              void runBulk({
                action: 'setDueDate',
                taskIds: selectedTaskIds,
                dueDate: bulkDue,
              })
            }
          >
            Set due date
          </Button>
          <Button
            variant="secondary"
            disabled={selectedTaskIds.length === 0 || bulkLocked}
            onClick={() =>
              void runBulk({ action: 'setDueDate', taskIds: selectedTaskIds, dueDate: null })
            }
          >
            Clear due date
          </Button>
          <Button
            ref={deleteTrigger}
            variant="danger"
            disabled={selectedTaskIds.length === 0 || bulkLocked}
            onClick={() => {
              setBulkError(undefined)
              setDeleteOpen(true)
            }}
          >
            Delete
          </Button>
          <Button
            variant="ghost"
            disabled={orderedIds.length === 0 || bulkLocked}
            onClick={selectAll}
          >
            Select all
          </Button>
        </div>
      )}

      {!deleteOpen && bulkErrorNotice}
      {!deleteOpen && bulkRecoveryNotice}

      <p role="status" className="text-fg-muted empty:hidden">
        {filtering && tasks && !list.isPlaceholderData
          ? `${tasks.length} matching ${tasks.length === 1 ? 'task' : 'tasks'}`
          : ''}
      </p>

      <div {...keepFocus} className="flex flex-col gap-3">
        {failure && (
          <ErrorState title="Could not load tasks" description={failure.message} onRetry={retry} />
        )}
        {!tasks ? (
          !failure && <ListSkeleton />
        ) : tasks.length === 0 ? (
          filtering ? (
            <EmptyState
              title="No tasks match"
              description="Try other words or clear the filters."
            />
          ) : (
            <EmptyState
              {...emptyViews[spec.view]}
              action={<Button onClick={() => addTask(spec)}>Add task</Button>}
            />
          )
        ) : (
          groups.map((group) => (
            <section key={group.key} aria-labelledby={`group-${group.key}`}>
              {/* Stays on top while its rows pass under it. */}
              <div className="sticky top-0 z-10 flex items-baseline gap-2 border-b border-control bg-canvas px-1 pt-3 pb-1.5">
                <h2
                  id={`group-${group.key}`}
                  className="font-display text-[1.05rem] font-semibold italic"
                >
                  {group.title}
                </h2>
                <span aria-hidden className="tabular text-xs text-fg-muted">
                  {group.tasks.length}
                </span>
              </div>
              <ul>
                {group.tasks.map((task) => (
                  <TaskRow
                    key={task.id}
                    task={task}
                    today={today}
                    showProject={spec.view !== 'inbox' && spec.view !== 'project'}
                    // Not while rows of another filter are still on screen.
                    leavesWhenDone={applied.status === 'open' && !list.isPlaceholderData}
                    projects={projects.data ?? []}
                    onMove={(target) => {
                      void runBulk(moveInput([task.id], target, today))
                    }}
                    selection={
                      bulkMode
                        ? {
                            selected: selectedSet.has(task.id),
                            onSelect: (checked, shift) => handleSelect(task.id, checked, shift),
                          }
                        : undefined
                    }
                    locked={bulkLocked}
                  />
                ))}
              </ul>
            </section>
          ))
        )}
      </div>

      {/* Out of the list flow so appearing mid-drag never shifts the rows under the pointer. */}
      {!wide && activeTaskId && (
        <section
          aria-label="Move task to"
          className="fixed inset-x-3 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 mx-auto max-w-3xl rounded-panel border border-dashed border-accent bg-panel p-2 shadow-paper"
        >
          <p className="pb-1 text-xs text-fg-muted">Drop the task to move it</p>
          <div className="flex flex-wrap gap-2">
            <DropTarget target={{ kind: 'today' }} label="Today" />
            {(projects.data ?? []).map((project) => (
              <DropTarget
                key={project.id}
                target={{ kind: 'project', projectId: project.id }}
                label={project.name}
              />
            ))}
          </div>
        </section>
      )}

      <Dialog
        open={deleteOpen}
        onOpenChange={(open) => {
          setDeleteOpen(open)
          if (!open) setBulkError(undefined)
        }}
      >
        <DialogContent
          title={`Delete ${selectedTaskIds.length} ${selectedTaskIds.length === 1 ? 'task' : 'tasks'}?`}
          description="They will be removed for good. This cannot be undone."
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            deleteTrigger.current?.focus()
          }}
        >
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={bulkBusy || recovery !== undefined}
              onClick={() => void runBulk({ action: 'delete', taskIds: selectedTaskIds })}
            >
              Delete
            </Button>
          </div>
          {bulkErrorNotice}
          {bulkRecoveryNotice}
        </DialogContent>
      </Dialog>
    </div>
  )
}
