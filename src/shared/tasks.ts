import { z } from 'zod'
import { isValidDate, isValidTimeZone } from './dates.ts'
import { labelNameSchema } from './labels.ts'
import { limits } from './limits.ts'
import { recurrenceRuleSchema } from './recurrence.ts'

/** Lowest first; the position in this list is the rank used for sorting. */
export const priorities = ['low', 'medium', 'high', 'urgent'] as const
export type Priority = (typeof priorities)[number]

export const taskStatuses = ['open', 'done'] as const
export type TaskStatus = (typeof taskStatuses)[number]

export const taskStatusFilters = ['open', 'done', 'all'] as const
export type TaskStatusFilter = (typeof taskStatusFilters)[number]

export const taskViews = ['inbox', 'today', 'upcoming', 'project', 'label'] as const
export type TaskView = (typeof taskViews)[number]

/** Position of a priority from lowest (0) to highest (3). */
export function priorityRank(priority: Priority): number {
  return priorities.indexOf(priority)
}

/** A real calendar day written `YYYY-MM-DD`. */
export const dateSchema = z
  .string({ error: 'Enter a date written YYYY-MM-DD.' })
  .refine(isValidDate, 'Enter a real date written YYYY-MM-DD.')

export const prioritySchema = z.enum(priorities, {
  error: 'Choose low, medium, high or urgent.',
})

const idSchema = z.string({ error: 'An id is required.' }).min(1, 'An id is required.')

export const taskTitleSchema = z
  .string({ error: 'Enter a title.' })
  .trim()
  .min(1, 'Enter a title.')
  .max(limits.taskTitle.max, `Use at most ${limits.taskTitle.max} characters.`)

export const taskNotesSchema = z
  .string({ error: 'Notes must be text.' })
  .max(limits.taskNotes.max, `Use at most ${limits.taskNotes.max} characters.`)

export const taskLabelsSchema = z
  .array(labelNameSchema, { error: 'Labels must be a list of names.' })
  .max(limits.labelsPerTask, `Use at most ${limits.labelsPerTask} labels.`)

const createTaskShape = {
  title: taskTitleSchema,
  notes: taskNotesSchema.nullish(),
  dueDate: dateSchema.nullish(),
  recurrence: recurrenceRuleSchema.nullable().optional(),
  priority: prioritySchema.default('medium'),
  /** Defaults to the Inbox. */
  projectId: idSchema.optional(),
  /** Label names; a name that does not exist yet is created. */
  labels: taskLabelsSchema.optional(),
}

const RECURRENCE_NEEDS_DATE = { path: ['recurrence'], message: 'A repeat rule needs a due date.' }

export const createTaskInputSchema = z
  .object(createTaskShape)
  .refine((task) => task.recurrence == null || task.dueDate != null, RECURRENCE_NEEDS_DATE)
export type CreateTaskInput = z.input<typeof createTaskInputSchema>

const updateTaskShape = {
  title: taskTitleSchema.optional(),
  /** `null` clears the notes. */
  notes: taskNotesSchema.nullable().optional(),
  /** `null` clears the due date. */
  dueDate: dateSchema.nullable().optional(),
  recurrence: recurrenceRuleSchema.nullable().optional(),
  priority: prioritySchema.optional(),
  projectId: idSchema.optional(),
  /** Replaces the whole set of labels. */
  labels: taskLabelsSchema.optional(),
}

const hasAField = (value: Record<string, unknown>) =>
  Object.values(value).some((field) => field !== undefined)

const NOTHING_TO_CHANGE = 'Change at least one field.'

export const updateTaskInputSchema = z
  .object(updateTaskShape)
  .refine(hasAField, NOTHING_TO_CHANGE)
  .refine((task) => task.recurrence == null || task.dueDate !== null, RECURRENCE_NEEDS_DATE)
export type UpdateTaskInput = z.input<typeof updateTaskInputSchema>

const bulkTaskIdsSchema = z
  .array(idSchema)
  .min(1)
  .max(limits.tasksPerBulkAction)
  .refine((ids) => new Set(ids).size === ids.length, 'Choose distinct tasks.')

export const bulkTaskInputSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.enum(['complete', 'reopen', 'delete']), taskIds: bulkTaskIdsSchema }),
  z.strictObject({ action: z.literal('move'), taskIds: bulkTaskIdsSchema, projectId: idSchema }),
  z.strictObject({
    action: z.literal('setPriority'),
    taskIds: bulkTaskIdsSchema,
    priority: prioritySchema,
  }),
  z.strictObject({
    action: z.literal('setDueDate'),
    taskIds: bulkTaskIdsSchema,
    dueDate: dateSchema.nullable(),
  }),
])
export type BulkTaskInput = z.input<typeof bulkTaskInputSchema>

/** The task as every caller sees it. */
export const taskSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  projectName: z.string(),
  title: z.string(),
  notes: z.string().nullable(),
  dueDate: z.string().nullable(),
  priority: prioritySchema,
  status: z.enum(taskStatuses),
  completedAt: z.string().nullable(),
  recurrence: recurrenceRuleSchema.nullable(),
  subtaskCount: z.number().int().min(0),
  doneSubtaskCount: z.number().int().min(0),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** Label names in alphabetical order. */
  labels: z.array(z.string()),
})
export type Task = z.infer<typeof taskSchema>

const searchTextSchema = z
  .string({ error: 'The search text must be text.' })
  .trim()
  .max(limits.searchText, `Use at most ${limits.searchText} characters.`)

/**
 * What a list request can ask for. `today` is always the browser's local date. A `status` other
 * than `open` replaces the open-only rule of a view. Filters combine.
 */
export const listTasksQuerySchema = z
  .object({
    view: z.enum(taskViews, { error: `Choose one of ${taskViews.join(', ')}.` }).optional(),
    projectId: idSchema.optional(),
    label: labelNameSchema.optional(),
    status: z.enum(taskStatusFilters, { error: 'Choose open, done or all.' }).default('open'),
    priority: prioritySchema.optional(),
    q: searchTextSchema.optional(),
    dueFrom: dateSchema.optional(),
    dueTo: dateSchema.optional(),
    /** Query strings arrive as text, so this one is converted. */
    limit: z.coerce.number().int().min(1).max(limits.tasksPerUser).optional(),
    today: dateSchema,
  })
  .superRefine((query, context) => {
    if (query.view === 'project' && query.projectId === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['projectId'],
        message: 'A project view needs a project.',
      })
    }
    if (query.view === 'label' && query.label === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['label'],
        message: 'A label view needs a label.',
      })
    }
  })
export type ListTasksQuery = z.input<typeof listTasksQuerySchema>

export const taskCountsQuerySchema = z.object({
  today: dateSchema,
  timeZone: z.string().refine(isValidTimeZone, 'Choose a valid IANA time zone.').optional(),
})
export type TaskCountsQuery = z.input<typeof taskCountsQuerySchema>

/** Open tasks behind the sidebar entries. */
export const taskCountsSchema = z.object({
  inbox: z.number().int().min(0),
  today: z.number().int().min(0),
  upcoming: z.number().int().min(0),
  doneToday: z.number().int().min(0),
})
export type TaskCounts = z.infer<typeof taskCountsSchema>
