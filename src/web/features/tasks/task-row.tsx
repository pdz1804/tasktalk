import { Pencil } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { limits } from '../../../shared/limits.ts'
import { dateSchema, taskTitleSchema } from '../../../shared/tasks.ts'
import type { Priority, Task } from '../../../shared/tasks.ts'
import { Button } from '../../components/ui/button.tsx'
import { Checkbox } from '../../components/ui/checkbox.tsx'
import { Select } from '../../components/ui/select.tsx'
import { cn } from '../../lib/cn.ts'
import { dialogBus } from '../../lib/dialog-bus.ts'
import { useHighlightedTaskId } from '../../lib/highlight.ts'
import { scrollBehavior } from '../../lib/use-media-query.ts'
import { formatDay } from './grouping.ts'
import { InlineField } from './inline-field.tsx'
import { useFieldSave, useQuickChange } from './mutations.ts'
import { priorityDots, priorityOptions } from './priority.ts'

interface TaskRowProps {
  task: Task
  today: string
  showProject: boolean
  /** The list holds open tasks only, so completing this one takes it off the screen. */
  leavesWhenDone: boolean
}

export function TaskRow({ task, today, showProject, leavesWhenDone }: TaskRowProps) {
  const row = useRef<HTMLLIElement>(null)
  const highlighted = useHighlightedTaskId() === task.id
  const quick = useQuickChange(task)
  const save = useFieldSave(task)
  const done = task.status === 'done'
  const due = task.dueDate ? formatDay(task.dueDate, today) : 'No date'
  const overdue = !done && task.dueDate !== null && task.dueDate < today

  useEffect(() => {
    if (highlighted) row.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'nearest' })
  }, [highlighted])

  return (
    <li
      ref={row}
      data-task={task.id}
      data-highlighted={highlighted || undefined}
      className={cn(
        // The margins keep a row or a focused control scrolled into view clear of the group heading
        // that stays on top. The wider gap keeps the checkbox touch area off the title.
        'group flex scroll-mt-14 **:scroll-mt-14 items-start gap-2 border-b border-line px-1 py-1.5 max-md:gap-3',
        'transition-[opacity,background-color] duration-(--dur-done) ease-in hover:bg-hover',
        'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent has-[:focus-visible]:ring-inset',
        done && leavesWhenDone && 'opacity-40',
        highlighted && 'bg-accent-soft ring-2 ring-accent',
      )}
    >
      <span className="flex h-10 items-center md:h-8">
        <Checkbox
          aria-label={`${done ? 'Reopen' : 'Complete'} ${task.title}`}
          checked={done}
          data-control="done"
          // Not `disabled`, which would drop the focus to the page while the save is on its way.
          aria-disabled={quick.isPending || undefined}
          // A tick being saved stays at full strength, or it could hardly be seen being drawn.
          className="aria-disabled:data-[state=unchecked]:opacity-50"
          onCheckedChange={(checked) => {
            const done = checked === true
            if (!quick.isPending) quick.mutate({ kind: 'status', done, leaves: leavesWhenDone })
          }}
        />
      </span>

      <div className="min-w-0 flex-1">
        <div data-control="title">
          <InlineField
            type="text"
            value={task.title}
            label={`Title of ${task.title}`}
            buttonLabel={`Edit title: ${task.title}`}
            maxLength={limits.taskTitle.max}
            className={cn(
              'w-full font-display text-[1.08rem] font-medium break-words',
              done && 'text-fg-muted',
            )}
            check={(draft) => taskTitleSchema.safeParse(draft).error?.issues[0]?.message}
            save={(draft) => save({ title: draft.trim() })}
          >
            {/* A line drawn along the words, one line of text after the other. */}
            <span
              className={cn(
                'bg-[linear-gradient(currentColor,currentColor)] bg-[position:0_55%] bg-no-repeat',
                'transition-[background-size] duration-(--dur-done) ease-(--ease-settle)',
                done ? 'bg-[length:100%_1px] forced-colors:line-through' : 'bg-[length:0%_1px]',
              )}
            >
              {task.title}
            </span>
          </InlineField>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span data-control="due" className="flex min-w-0">
            <InlineField
              type="date"
              value={task.dueDate ?? ''}
              label={`Due date of ${task.title}`}
              buttonLabel={`Due date of ${task.title}: ${due}`}
              className={cn(
                'tabular text-xs',
                overdue ? 'font-semibold text-danger' : 'text-fg-muted',
              )}
              check={(draft) =>
                draft === '' ? undefined : dateSchema.safeParse(draft).error?.issues[0]?.message
              }
              save={(draft) => save({ dueDate: draft || null })}
            >
              {due}
            </InlineField>
          </span>
          <span
            data-control="priority"
            // A second choice is not taken while the first is saved. The group says so for the
            // picker inside it, which stays enabled so it keeps the focus.
            role="group"
            aria-disabled={quick.isPending || undefined}
            className="flex items-center gap-1 aria-disabled:opacity-50"
          >
            <span
              aria-hidden
              className={cn('size-2 shrink-0 rounded-full', priorityDots[task.priority])}
            />
            <Select
              aria-label={`Priority of ${task.title}`}
              className="w-auto border-transparent bg-transparent text-xs hover:border-control"
              options={priorityOptions}
              value={task.priority}
              onValueChange={(value) => {
                if (!quick.isPending) {
                  quick.mutate({ kind: 'priority', priority: value as Priority })
                }
              }}
            />
          </span>
          {showProject && (
            <span className="min-w-0 text-xs text-fg-muted [overflow-wrap:anywhere]">
              {task.projectName}
            </span>
          )}
          {task.labels.map((label) => (
            <span
              key={label}
              className="rounded-control border border-control px-1.5 font-display text-[0.8125rem] break-all italic"
            >
              {label}
            </span>
          ))}
        </div>
      </div>

      <Button
        variant="ghost"
        size="icon"
        data-control="edit"
        // Out of sight only where a pointer can bring it back; it stays in the tab order.
        className="group-focus-within:opacity-100 group-hover:opacity-100 md:[@media(hover:hover)_and_(pointer:fine)]:opacity-0"
        aria-label={`Edit details of ${task.title}`}
        onClick={() => dialogBus.open({ kind: 'task', mode: 'edit', taskId: task.id })}
      >
        <Pencil className="size-4" aria-hidden />
      </Button>
    </li>
  )
}
