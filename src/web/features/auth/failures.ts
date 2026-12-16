import type { z } from 'zod'
import { ApiError } from '../../lib/api.ts'

export type FieldName = 'email' | 'password'

/** Why a submit was refused: messages for the fields, or one for the form as a whole. */
export interface Failure {
  fields: Partial<Record<FieldName, string | undefined>>
  form?: string
}

const isFieldName = (value: unknown): value is FieldName =>
  value === 'email' || value === 'password'

/** The first message of each field, worded by the shared schema the server also checks with. */
export function inputFailure(error: z.ZodError): Failure {
  const fields: Failure['fields'] = {}
  for (const issue of error.issues) {
    const name = issue.path[0]
    if (isFieldName(name)) fields[name] ??= issue.message
  }
  return { fields }
}

export function requestFailure(error: unknown): Failure {
  if (!(error instanceof ApiError)) {
    return { fields: {}, form: 'Something went wrong. Please try again.' }
  }
  if (error.status === 429) {
    return { fields: {}, form: 'Too many attempts. Please try again later.' }
  }
  const fields: Failure['fields'] = {}
  for (const [name, message] of Object.entries(error.fields ?? {})) {
    if (isFieldName(name)) fields[name] = message
  }
  return Object.keys(fields).length > 0 ? { fields } : { fields, form: error.message }
}
