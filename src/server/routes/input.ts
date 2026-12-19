import type { Context, MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { z } from 'zod'
import { AppError, errorBody } from '../../shared/errors.ts'
import type { AuthEnv } from '../auth/index.ts'
import { parseInput } from '../services/validate.ts'

export const MAX_BODY_BYTES = 100 * 1024
export const MAX_IMPORT_BYTES = 1024 * 1024

export const restBodyLimit: MiddlewareHandler = bodyLimit({
  maxSize: MAX_BODY_BYTES,
  onError: (c) => c.json(errorBody('PAYLOAD_TOO_LARGE', 'That request is too large.'), 413),
})

/**
 * Caps the import body while it streams, ignoring Content-Length, so a missing or false length
 * cannot bypass the limit. Buffers at most the cap before the handler parses it.
 */
export const importBodyLimit: MiddlewareHandler = async (c, next) => {
  const source = c.req.raw.body
  if (!source) return next()
  const reader = source.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_IMPORT_BYTES) {
        await reader.cancel().catch(() => {})
        throw new AppError('PAYLOAD_TOO_LARGE', 'That import file is too large.')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const body = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }
  let input: unknown
  try {
    input = JSON.parse(new TextDecoder().decode(body))
  } catch {
    throw new AppError('VALIDATION_ERROR', 'Send the details as JSON.')
  }
  c.req.addValidatedData('json', input as object)
  await next()
}

/** Whether the request carries at least one byte. Reads no further than that. */
async function hasBody(request: Request): Promise<boolean> {
  const reader = request.body?.getReader()
  if (!reader) return false
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return false
      if (value.byteLength > 0) return true
    }
  } finally {
    reader.releaseLock()
  }
}

/**
 * A change with a body must say the body is JSON. The readers parse whatever arrives, so without
 * this a form posted by a page would be accepted as JSON. A change without a body needs no type.
 */
export const jsonBodiesOnly: MiddlewareHandler = async (c, next) => {
  if (c.req.method === 'GET' || c.req.method === 'HEAD' || c.req.method === 'OPTIONS') return next()
  const type = c.req.header('content-type')?.split(';')[0]?.trim().toLowerCase()
  if (type !== 'application/json' && (await hasBody(c.req.raw))) {
    throw new AppError('VALIDATION_ERROR', 'Send the details as JSON.')
  }
  return next()
}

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
