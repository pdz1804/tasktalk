import { z } from 'zod'
import { limits } from './limits.ts'

export const labelNameSchema = z
  .string({ error: 'Enter a label name.' })
  .trim()
  .min(1, 'Enter a label name.')
  .max(limits.labelName.max, `Use at most ${limits.labelName.max} characters.`)

export const createLabelInputSchema = z.object({ name: labelNameSchema })
export type CreateLabelInput = z.input<typeof createLabelInputSchema>

export const labelSchema = z.object({
  id: z.string(),
  name: z.string(),
  createdAt: z.string(),
  /** Open tasks that carry the label. */
  openCount: z.number().int().min(0),
})
export type Label = z.infer<typeof labelSchema>
