import { Plus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import type { ListTasksQuery } from '../../../shared/tasks.ts'
import { EmptyState, ErrorState } from '../../components/empty-state.tsx'
import { Button } from '../../components/ui/button.tsx'
import { Skeleton } from '../../components/ui/skeleton.tsx'
import { ApiError } from '../../lib/api.ts'
import { cn } from '../../lib/cn.ts'
import { dialogBus } from '../../lib/dialog-bus.ts'
import { highlightStore } from '../../lib/highlight.ts'
import { FilterBar } from './filter-bar.tsx'
import { isFiltering, noFilters } from './filters.ts'
import type { Filters } from './filters.ts'
import { groupTasks } from './grouping.ts'
import { useLabels, useProjects, useTaskList } from './queries.ts'
import { TaskRow } from './task-row.tsx'
import { revealOf } from './reveal.ts'
import { useKeepFocus } from './use-keep-focus.ts'
import { useToday } from './use-today.ts'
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

/** One view: its heading, the filters and the grouped rows. Mounted anew for every view. */
export function TaskPage({ spec }: { spec: ViewSpec }) {
  const today = useToday()
  const heading = useRef<HTMLHeadingElement>(null)
  const keepFocus = useKeepFocus(heading)
  // Opened to show one task: nothing may filter it out, and it is flashed once it is listed.
  const location = useLocation()
  const reveal = revealOf(location.state)
  const urlQuery = new URLSearchParams(location.search).get('q') ?? ''
  const revealed = () => ({ ...noFilters, q: urlQuery, status: reveal?.status ?? noFilters.status })
  const [filters, setFilters] = useState<Filters>(revealed)
  const [entry, setEntry] = useState(location.key)
  if (entry !== location.key) {
    setEntry(location.key)
    setFilters(revealed())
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

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 p-3 md:p-5">
      <div className="flex items-end justify-between gap-2 border-b border-fg pb-2">
        <h1
          ref={heading}
          tabIndex={-1}
          className="min-w-0 font-display text-3xl leading-tight font-medium tracking-tight break-words md:text-[2.3rem]"
        >
          {title}
        </h1>
        <Button variant="primary" onClick={() => addTask(spec)}>
          <Plus className="size-4" aria-hidden />
          Add task
        </Button>
      </div>
      <FilterBar filters={filters} onChange={setFilters} />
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
          groupTasks(tasks, spec.view, today).map((group) => (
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
                  />
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </div>
  )
}
