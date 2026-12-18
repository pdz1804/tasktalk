import { z } from 'zod'
import { labelNameSchema } from './labels.ts'
import { limits } from './limits.ts'
import { projectNameSchema } from './projects.ts'
import { recurrenceRuleSchema } from './recurrence.ts'
import { subtaskContentSchema } from './subtasks.ts'
import {
  dateSchema,
  prioritySchema,
  taskNotesSchema,
  taskStatuses,
  taskTitleSchema,
} from './tasks.ts'
import { utcTimestampSchema } from './timestamps.ts'

export const exportQuerySchema = z.strictObject({ format: z.enum(['json', 'csv']).default('json') })
export type ExportQuery = z.input<typeof exportQuerySchema>

const refSchema = z.number().int().positive()

const exportProjectSchema = z.strictObject({
  ref: refSchema,
  name: projectNameSchema,
  isInbox: z.boolean(),
  createdAt: utcTimestampSchema,
})

const exportLabelSchema = z.strictObject({
  ref: refSchema,
  name: labelNameSchema,
  createdAt: utcTimestampSchema,
})

const exportTaskSchema = z
  .strictObject({
    projectRef: refSchema,
    labelRefs: z.array(refSchema).max(limits.labelsPerTask),
    title: taskTitleSchema,
    notes: taskNotesSchema.nullable(),
    dueDate: dateSchema.nullable(),
    priority: prioritySchema,
    status: z.enum(taskStatuses),
    completedAt: utcTimestampSchema.nullable(),
    createdAt: utcTimestampSchema,
    updatedAt: utcTimestampSchema,
    recurrence: recurrenceRuleSchema.nullable(),
    recurrenceAdvanced: z.boolean(),
    subtasks: z.array(subtaskContentSchema).max(limits.subtasksPerTask),
  })
  .refine((task) => (task.status === 'done') === (task.completedAt !== null), {
    path: ['completedAt'],
    message: 'A done task needs a completion timestamp. An open task must leave it empty.',
  })
  .refine((task) => task.recurrence === null || task.dueDate !== null, {
    path: ['recurrence'],
    message: 'A repeat rule needs a due date.',
  })
  .refine((task) => new Set(task.labelRefs).size === task.labelRefs.length, {
    path: ['labelRefs'],
    message: 'Use distinct label references on each task.',
  })

function collectRefs(
  rows: readonly { ref: number; name: string }[],
  collection: 'projects' | 'labels',
  context: z.RefinementCtx,
): Set<number> {
  const refs = new Set<number>()
  const names = new Set<string>()
  rows.forEach(({ ref, name }, row) => {
    if (refs.has(ref)) {
      context.addIssue({
        code: 'custom',
        path: [collection, row, 'ref'],
        message: 'Duplicate reference.',
      })
    }
    const nameKey = name.toLowerCase()
    if (names.has(nameKey)) {
      context.addIssue({
        code: 'custom',
        path: [collection, row, 'name'],
        message: 'Duplicate name.',
      })
    }
    refs.add(ref)
    names.add(nameKey)
  })
  return refs
}

/** The same portable document is validated on export and import. Ownership and account caps are checked when importing. */
export const dataExportV1Schema = z
  .strictObject({
    formatVersion: z.literal(1),
    projects: z.array(exportProjectSchema),
    labels: z.array(exportLabelSchema),
    tasks: z.array(exportTaskSchema),
  })
  .superRefine(({ projects, labels, tasks }, context) => {
    const projectRefs = collectRefs(projects, 'projects', context)
    const labelRefs = collectRefs(labels, 'labels', context)

    if (projects.filter((project) => project.isInbox).length !== 1) {
      context.addIssue({ code: 'custom', message: 'The file must contain exactly one Inbox.' })
    }
    projects.forEach((project, row) => {
      if (project.isInbox && project.name !== 'Inbox') {
        context.addIssue({
          code: 'custom',
          path: ['projects', row, 'name'],
          message: 'The Inbox project must be named Inbox.',
        })
      }
    })

    tasks.forEach((task, row) => {
      if (!projectRefs.has(task.projectRef)) {
        context.addIssue({
          code: 'custom',
          path: ['tasks', row, 'projectRef'],
          message: 'This project reference is missing from the file.',
        })
      }
      if (task.labelRefs.some((ref) => !labelRefs.has(ref))) {
        context.addIssue({
          code: 'custom',
          path: ['tasks', row, 'labelRefs'],
          message: 'A label reference is missing from the file.',
        })
      }
    })
  })
export type DataExportV1 = z.infer<typeof dataExportV1Schema>
