import type { Context, ErrorHandler, NotFoundHandler } from 'hono'
import { ZodError } from 'zod'
import { AppError, errorBody } from '../../shared/errors.ts'

/** Turns a zod failure into the field map of a `VALIDATION_ERROR` body (first message per field). */
export function zodFields(error: ZodError): Record<string, string> {
  const fields: Record<string, string> = {}
  for (const issue of error.issues) {
    const name = issue.path.join('.') || '_'
    fields[name] ??= issue.message
  }
  return fields
}

/** Maps what a route threw to the one error body of the API. Unknown errors reveal nothing. */
export function createErrorHandler(log: (message: string, error: unknown) => void): ErrorHandler {
  return (error, c: Context) => {
    if (error instanceof AppError) return c.json(error.toBody(), error.status)
    if (error instanceof ZodError) {
      const body = errorBody('VALIDATION_ERROR', 'Some fields are not valid.', zodFields(error))
      return c.json(body, 400)
    }
    log('unhandled error', error)
    return c.json(errorBody('INTERNAL', 'Something went wrong on the server.'), 500)
  }
}

export const notFoundHandler: NotFoundHandler = (c) =>
  c.json(errorBody('NOT_FOUND', 'There is nothing at this address.'), 404)
