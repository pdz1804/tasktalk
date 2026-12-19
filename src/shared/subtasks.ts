import { z } from 'zod'
import { limits } from './limits.ts'

const subtaskTitleSchema = z
  .string({ error: 'Enter a title.' })
  .trim()
  .min(1, 'Enter a title.')
  .max(limits.subtaskTitle.max, `Use at most ${limits.subtaskTitle.max} characters.`)

export const subtaskContentSchema = z.strictObject({ title: subtaskTitleSchema, done: z.boolean() })

export const createSubtaskInputSchema = subtaskContentSchema.pick({ title: true })
export type CreateSubtaskInput = z.input<typeof createSubtaskInputSchema>

export const updateSubtaskInputSchema = subtaskContentSchema
  .partial()
  .refine(
    (item) => item.title !== undefined || item.done !== undefined,
    'Change at least one field.',
  )
export type UpdateSubtaskInput = z.input<typeof updateSubtaskInputSchema>

export const subtaskSchema = subtaskContentSchema.extend({
  id: z.uuid(),
  position: z.number().int().positive(),
})
export type Subtask = z.infer<typeof subtaskSchema>
