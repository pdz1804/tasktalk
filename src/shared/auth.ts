import { z } from 'zod'
import { limits } from './limits.ts'

/** Letter case never matters for an address, so it is folded here once. */
const emailSchema = z
  .string({ error: 'Enter your email address.' })
  .trim()
  .toLowerCase()
  .pipe(
    z
      .email({ error: 'Enter a valid email address.' })
      .min(limits.email.min, 'Enter a valid email address.')
      .max(limits.email.max, `Use at most ${limits.email.max} characters.`),
  )

const newPasswordSchema = z
  .string({ error: 'Choose a password.' })
  .min(limits.password.min, `Use at least ${limits.password.min} characters.`)
  .max(limits.password.max, `Use at most ${limits.password.max} characters.`)

export const signUpInputSchema = z.object({ email: emailSchema, password: newPasswordSchema })
export type SignUpInput = z.infer<typeof signUpInputSchema>

/** Sign-in only checks that something was typed; a wrong value gets the one generic answer. */
export const signInInputSchema = z.object({
  email: emailSchema,
  password: z
    .string({ error: 'Enter your password.' })
    .min(1, 'Enter your password.')
    .max(limits.password.max, `Use at most ${limits.password.max} characters.`),
})
export type SignInInput = z.infer<typeof signInInputSchema>
