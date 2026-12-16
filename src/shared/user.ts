import { z } from 'zod'

/** The person as the browser sees them: never the password hash. */
export const userSchema = z.object({
  id: z.string().min(1),
  email: z.string().min(1),
})
export type User = z.infer<typeof userSchema>
