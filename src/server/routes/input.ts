import type { Context, MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { z } from 'zod'
import { AppError, errorBody } from '../../shared/errors.ts'
import type { AuthEnv } from '../auth/index.ts'
import { parseInput } from '../services/validate.ts'

export const MAX_BODY_BYTES = 100 * 1024

export const restBodyLimit: MiddlewareHandler = bodyLimit({
  maxSize: MAX_BODY_BYTES,
  onError: (c) => c.json(errorBody('PAYLOAD_TOO_LARGE', 'That request is too large.'), 413),
})

async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json()
  } catch {
    throw new AppError('VALIDATION_ERROR', 'Send the details as JSON.')
  }
}

/**
 * Checks the JSON body against a shared schema. The types are what give the browser's typed client
 * its `json` argument. Hono's own validator is not used: it reports broken JSON with an exception
 * that the error handler would answer as a server error.
 */
export function jsonBody<S extends z.ZodType>(
  schema: S,
): MiddlewareHandler<AuthEnv, string, { in: { json: z.input<S> }; out: { json: z.output<S> } }> {
  return async (c, next) => {
    c.req.addValidatedData('json', parseInput(schema, await readJson(c)) as object)
    await next()
  }
}

/** The same for the query string; `valid('query')` is what the schema made of it. */
export function queryInput<S extends z.ZodType>(
  schema: S,
): MiddlewareHandler<AuthEnv, string, { in: { query: z.input<S> }; out: { query: z.output<S> } }> {
  return async (c, next) => {
    c.req.addValidatedData('query', parseInput(schema, c.req.query()) as object)
    await next()
  }
}
