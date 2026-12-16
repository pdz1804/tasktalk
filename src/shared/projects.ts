import { z } from 'zod'
import { limits } from './limits.ts'

export const projectNameSchema = z
  .string({ error: 'Enter a project name.' })
  .trim()
  .min(1, 'Enter a project name.')
  .max(limits.projectName.max, `Use at most ${limits.projectName.max} characters.`)

export const createProjectInputSchema = z.object({ name: projectNameSchema })
export type CreateProjectInput = z.input<typeof createProjectInputSchema>

export const renameProjectInputSchema = createProjectInputSchema
export type RenameProjectInput = CreateProjectInput

export const projectSchema = z.object({
  id: z.string(),
  name: z.string(),
  isInbox: z.boolean(),
  createdAt: z.string(),
  /** Open tasks in the project. */
  openCount: z.number().int().min(0),
})
export type Project = z.infer<typeof projectSchema>
