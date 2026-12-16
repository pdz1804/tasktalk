import { z } from 'zod'
import { labelNameSchema } from './labels.ts'
import { limits } from './limits.ts'
import {
  createTaskInputSchema,
  dateSchema,
  prioritySchema,
  taskStatuses,
  taskTitleSchema,
  taskNotesSchema,
  taskLabelsSchema,
} from './tasks.ts'

// The shapes of the six chat tools. The model supplies none of `userId`, `today` or an account:
// those come from the request, so no input below has a place for them.

const idSchema = z.string().min(1)

export const toolFailureCodes = ['NOT_FOUND', 'VALIDATION_ERROR', 'LIMIT_REACHED'] as const

export const listProjectsToolInputSchema = z.object({})

export const listTasksToolInputSchema = z.object({
  projectId: idSchema.optional(),
  label: labelNameSchema.optional(),
  status: z.enum(['open', 'done', 'all']).default('open'),
  priority: prioritySchema.optional(),
  dueFrom: dateSchema.optional(),
  dueTo: dateSchema.optional(),
  search: z.string().max(limits.searchText).optional(),
  limit: z.number().int().min(1).max(50).default(20),
})

export const createTaskToolInputSchema = createTaskInputSchema

const hasAFieldBesidesId = (value: Record<string, unknown>) =>
  Object.entries(value).some(([key, field]) => key !== 'id' && field !== undefined)

export const updateTaskToolInputSchema = z
  .object({
    id: idSchema,
    title: taskTitleSchema.optional(),
    notes: taskNotesSchema.nullable().optional(),
    dueDate: dateSchema.nullable().optional(),
    priority: prioritySchema.optional(),
    projectId: idSchema.optional(),
    labels: taskLabelsSchema.optional(),
  })
  .refine(hasAFieldBesidesId, 'Change at least one field besides id.')

export const completeTaskToolInputSchema = z.object({
  id: idSchema,
  done: z.boolean().default(true),
})

export const deleteTaskToolInputSchema = z.object({ id: idSchema })

/** What the chat shows for every action the assistant took. */
export const receiptSchema = z.object({
  action: z.enum(['created', 'updated', 'completed', 'reopened', 'deleted']),
  taskId: z.string(),
  summary: z.string(),
})
export type Receipt = z.infer<typeof receiptSchema>

export const toolFailureSchema = z.object({
  ok: z.literal(false),
  code: z.enum(toolFailureCodes),
  message: z.string(),
})
export type ToolFailure = z.infer<typeof toolFailureSchema>

/** A task as the model reads it: short, with the project and labels by name. */
export const chatTaskSchema = z.object({
  id: z.string(),
  title: z.string(),
  dueDate: z.string().nullable(),
  priority: prioritySchema,
  status: z.enum(taskStatuses),
  project: z.string(),
  labels: z.array(z.string()),
})
export type ChatTask = z.infer<typeof chatTaskSchema>

export const listProjectsToolOutputSchema = z.union([
  z.object({
    ok: z.literal(true),
    projects: z.array(z.object({ id: z.string(), name: z.string(), openCount: z.number() })),
  }),
  toolFailureSchema,
])

export const listTasksToolOutputSchema = z.union([
  z.object({ ok: z.literal(true), tasks: z.array(chatTaskSchema) }),
  toolFailureSchema,
])

/** The output of `createTask`, `updateTask` and `completeTask`. */
export const taskChangeToolOutputSchema = z.union([
  z.object({ ok: z.literal(true), task: chatTaskSchema, receipt: receiptSchema }),
  toolFailureSchema,
])

export const deleteTaskToolOutputSchema = z.union([
  z.object({ ok: z.literal(true), receipt: receiptSchema }),
  toolFailureSchema,
])
