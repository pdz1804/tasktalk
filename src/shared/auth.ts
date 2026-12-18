import { z } from 'zod'
import { limits } from './limits.ts'
import { utcTimestampSchema } from './timestamps.ts'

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
const currentPasswordSchema = z
  .string({ error: 'Enter your password.' })
  .min(1, 'Enter your password.')
  .max(limits.password.max, `Use at most ${limits.password.max} characters.`)

export const signInInputSchema = z.object({
  email: emailSchema,
  password: currentPasswordSchema,
})
export type SignInInput = z.infer<typeof signInInputSchema>

export const changePasswordInputSchema = z.strictObject({
  currentPassword: currentPasswordSchema,
  newPassword: newPasswordSchema,
})
export type ChangePasswordInput = z.input<typeof changePasswordInputSchema>

export const deleteAccountInputSchema = z.strictObject({
  email: emailSchema,
  currentPassword: currentPasswordSchema,
})
export type DeleteAccountInput = z.input<typeof deleteAccountInputSchema>

export const sessionSchema = z.strictObject({
  id: z.string().min(1),
  createdAt: utcTimestampSchema,
  renewedAt: utcTimestampSchema,
  current: z.boolean(),
})
export type Session = z.infer<typeof sessionSchema>
