import type { z } from 'zod'
import { ApiError } from '../../lib/api.ts'

/** A message per field of a form; `form` holds what belongs to no field. */
export type FormErrors = Partial<Record<string, string>>

export function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Something went wrong. Try again.'
}

function collect(entries: [string, string][], known: readonly string[]): FormErrors {
  const errors: FormErrors = {}
  for (const [path, message] of entries) {
    // A list field reports its entries, as in `labels.0`.
    const name = path.split('.')[0] ?? ''
    errors[known.includes(name) ? name : 'form'] ??= message
  }
  return errors
}

export function schemaErrors(error: z.ZodError, known: readonly string[]): FormErrors {
  return collect(
    error.issues.map((issue) => [issue.path.join('.'), issue.message]),
    known,
  )
}

export function serverErrors(error: unknown, known: readonly string[]): FormErrors {
  const fields = error instanceof ApiError ? Object.entries(error.fields ?? {}) : []
  return fields.length > 0 ? collect(fields, known) : { form: messageOf(error) }
}
