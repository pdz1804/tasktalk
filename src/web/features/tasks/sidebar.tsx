import { CalendarDays, CalendarRange, Ellipsis, Folder, Inbox, Plus, Tag } from 'lucide-react'
import { useRef } from 'react'
import type { ReactNode } from 'react'
import { NavLink, useMatch, useNavigate } from 'react-router'
import {
  taskDropTargetId,
  useDroppable,
  useLeaveMenu,
  useTaskDrag,
} from '../../components/shell/app-shell.tsx'
import type { TaskDropTarget } from '../../components/shell/app-shell.tsx'
import { Button } from '../../components/ui/button.tsx'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu.tsx'
import { cn } from '../../lib/cn.ts'
import { dialogBus } from '../../lib/dialog-bus.ts'
import type { DialogRequest } from '../../lib/dialog-bus.ts'
import { useMediaQuery } from '../../lib/use-media-query.ts'
import { focusAfterDialog } from './focus-after-delete.ts'
import { useDeleteLabel } from './mutations.ts'
import { useLabels, useProjects, useTaskCounts } from './queries.ts'
import { useTimeZone, useToday } from './use-today.ts'
import { viewPaths } from './views.ts'

interface EntryProps {
  to: string
  icon: typeof Inbox
  name: string
  /** Open tasks behind the entry, once known. */
  count: number | undefined
}

function Entry({ to, icon: Icon, name, count }: EntryProps) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        cn(
          'flex h-10 min-w-0 flex-1 items-center gap-2 px-2 transition-colors duration-(--dur-fast) hover:bg-hover md:h-8',
          isActive ? 'font-bold shadow-[inset_3px_0_0_var(--accent)]' : 'rounded-control',
        )
      }
    >
      <Icon className="size-4 shrink-0 text-fg-muted" aria-hidden />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {count !== undefined && (
        <>
          <span aria-hidden className="tabular text-xs text-fg-muted">
            {count}
          </span>
          <span className="sr-only">, {count} open</span>
        </>
      )}
    </NavLink>
  )
}

function DropEntry({
  target,
  label,
  disabled,
  className,
  children,
}: {
  target: TaskDropTarget
  label: string
  disabled?: boolean
  className?: string
  children: ReactNode
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: taskDropTargetId(target),
    data: { label },
    disabled,
  })
  const { activeTaskId } = useTaskDrag()
  return (
    <li
      ref={setNodeRef}
      data-drop-target={target.kind === 'today' ? 'today' : `project-${target.projectId}`}
      className={cn(
        className,
        activeTaskId !== null &&
          !disabled &&
          'rounded-control outline-1 outline-dashed outline-accent',
        isOver && 'bg-accent-soft outline-2 outline-accent',
      )}
    >
      {children}
    </li>
  )
}

/** Opens a dialog from the sidebar, leaving the phone menu first. */
function useOpenDialog(): (request: DialogRequest) => void {
  const leaveMenu = useLeaveMenu()
  return (request) => {
    leaveMenu()
    dialogBus.open(request)
  }
}

interface RowAction {
  name: string
  request: DialogRequest
}

function RowMenu({ label, actions }: { label: string; actions: RowAction[] }) {
  const openDialog = useOpenDialog()
  const trigger = useRef<HTMLButtonElement>(null)
  const chosen = useRef<DialogRequest | null>(null)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button ref={trigger} variant="ghost" size="icon" aria-label={label}>
          <Ellipsis className="size-4" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        // The dialog waits for the menu to be gone, or the menu would take focus back from it.
        onCloseAutoFocus={(event) => {
          const request = chosen.current
          if (!request) return
          chosen.current = null
          event.preventDefault()
          trigger.current?.focus()
          openDialog(request)
        }}
      >
        {actions.map(({ name, request }) => (
          <DropdownMenuItem key={name} onSelect={() => (chosen.current = request)}>
            {name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Heading({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2
      id={id}
      className="mb-1 border-b border-line px-1.5 pt-4 pb-0.5 font-display text-[0.95rem] text-fg-muted italic"
    >
      {children}
    </h2>
  )
}

export function TaskSidebar() {
  const today = useToday()
  const timeZone = useTimeZone()
  const counts = useTaskCounts(today, timeZone)
  const projects = useProjects()
  const labels = useLabels()
  const deleteLabel = useDeleteLabel()
  const openDialog = useOpenDialog()
  const navigate = useNavigate()
  const wide = useMediaQuery('(min-width: 48rem)')
  const openProject = useMatch('/projects/:projectId')?.params.projectId
  const openLabel = useMatch('/labels/:labelId')?.params.labelId
  const inbox = projects.data?.find((project) => project.isInbox)
  const failed = [counts, projects, labels].filter((query) => query.isError)

  const labelDelete = (id: string, name: string): DialogRequest => ({
    kind: 'confirm',
    title: `Delete the label "${name}"?`,
    description: 'It is removed from its tasks. No task is deleted.',
    confirmLabel: 'Delete label',
    destructive: true,
    onConfirm: async () => {
      // Picked before the delete: the neighbour's menu, else the Inbox when it was the only label.
      const rows = labels.data ?? []
      const at = rows.findIndex((label) => label.id === id)
      const next = rows[at + 1] ?? rows[at - 1]
      const triggerOf = (labelId: string) =>
        document.querySelector<HTMLElement>(`[data-label="${labelId}"] button`)
      const leaving = triggerOf(id)
      await deleteLabel(id)
      focusAfterDialog(
        leaving,
        () =>
          (next && triggerOf(next.id)) ??
          document.querySelector<HTMLElement>(`#sidebar a[href="${viewPaths.inbox}"]`),
      )
      if (openLabel === id) void navigate(viewPaths.inbox)
    },
  })

  return (
    <div className="flex flex-col pb-2">
      <Button
        className="mb-2 justify-start"
        onClick={() =>
          openDialog({
            kind: 'task',
            mode: 'create',
            ...(openProject ? { projectId: openProject } : {}),
          })
        }
      >
        <Plus className="size-4" aria-hidden />
        Add task
      </Button>
      <ul>
        {inbox ? (
          <DropEntry
            target={{ kind: 'project', projectId: inbox.id }}
            label={inbox.name}
            disabled={!wide}
            className="flex"
          >
            <Entry to={viewPaths.inbox} icon={Inbox} name="Inbox" count={counts.data?.inbox} />
          </DropEntry>
        ) : (
          <li className="flex">
            <Entry to={viewPaths.inbox} icon={Inbox} name="Inbox" count={counts.data?.inbox} />
          </li>
        )}
        <DropEntry target={{ kind: 'today' }} label="Today" disabled={!wide} className="flex">
          <Entry to={viewPaths.today} icon={CalendarDays} name="Today" count={counts.data?.today} />
        </DropEntry>
        <li className="flex">
          <Entry
            to={viewPaths.upcoming}
            icon={CalendarRange}
            name="Upcoming"
            count={counts.data?.upcoming}
          />
        </li>
      </ul>

      <Heading id="sidebar-projects">Projects</Heading>
      <ul aria-labelledby="sidebar-projects">
        {projects.data
          ?.filter((project) => !project.isInbox)
          .map((project) => (
            <DropEntry
              key={project.id}
              target={{ kind: 'project', projectId: project.id }}
              label={project.name}
              disabled={!wide}
              className="flex items-center gap-1"
            >
              <Entry
                to={viewPaths.project(project.id)}
                icon={Folder}
                name={project.name}
                count={project.openCount}
              />
              <RowMenu
                label={`Actions for project ${project.name}`}
                actions={[
                  {
                    name: 'Rename',
                    request: { kind: 'project', mode: 'rename', projectId: project.id },
                  },
                  {
                    name: 'Delete',
                    request: { kind: 'project', mode: 'delete', projectId: project.id },
                  },
                ]}
              />
            </DropEntry>
          ))}
      </ul>
      <Button
        variant="ghost"
        className="justify-start"
        onClick={() => openDialog({ kind: 'project', mode: 'create' })}
      >
        <Plus className="size-4" aria-hidden />
        New project
      </Button>

      {labels.data && labels.data.length > 0 && (
        <>
          <Heading id="sidebar-labels">Labels</Heading>
          <ul aria-labelledby="sidebar-labels">
            {labels.data.map((label) => (
              <li key={label.id} data-label={label.id} className="flex items-center gap-1">
                <Entry
                  to={viewPaths.label(label.id)}
                  icon={Tag}
                  name={label.name}
                  count={label.openCount}
                />
                <RowMenu
                  label={`Actions for label ${label.name}`}
                  actions={[{ name: 'Delete', request: labelDelete(label.id, label.name) }]}
                />
              </li>
            ))}
          </ul>
        </>
      )}

      {failed.length > 0 && (
        <div role="alert" className="px-2 pt-3">
          <p className="text-fg-muted">Could not load the sidebar.</p>
          <Button variant="ghost" onClick={() => failed.forEach((query) => void query.refetch())}>
            Try again
          </Button>
        </div>
      )}
    </div>
  )
}
