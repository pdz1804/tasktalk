import type { z } from 'zod'
import { AppError } from '../../shared/errors.ts'
import { zodFields } from '../lib/errors.ts'

/**
 * Checks an input against its shared schema before anything is written. The routes and the chat
 * tools validate too, but a service never relies on its caller having done so.
 */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input)
  if (result.success) return result.data
  throw new AppError('VALIDATION_ERROR', 'Some fields are not valid.', zodFields(result.error))
}

/** A row of somebody else is reported exactly as a row that does not exist. */
export function notFound(what: 'project' | 'task' | 'label' | 'subtask'): AppError {
  return new AppError('NOT_FOUND', `That ${what} was not found.`)
}

export const now = (): string => new Date().toISOString()
