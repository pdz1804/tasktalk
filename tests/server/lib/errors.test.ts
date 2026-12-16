import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { createErrorHandler, notFoundHandler, zodFields } from '../../../src/server/lib/errors.ts'
import { AppError, errorBodySchema } from '../../../src/shared/errors.ts'

function appThatThrows(error: unknown) {
  const logged: unknown[] = []
  const app = new Hono()
    .onError(createErrorHandler((_message, e) => logged.push(e)))
    .notFound(notFoundHandler)
    .get('/boom', () => {
      throw error
    })
  return { app, logged }
}

describe('error handler', () => {
  it('answers an AppError with its status and body', async () => {
    const { app, logged } = appThatThrows(new AppError('LIMIT_REACHED', 'Too many projects.'))
    const res = await app.request('/boom')
    expect(res.status).toBe(409)
    expect(errorBodySchema.parse(await res.json())).toEqual({
      error: { code: 'LIMIT_REACHED', message: 'Too many projects.' },
    })
    expect(logged).toEqual([])
  })

  it('answers a zod failure with VALIDATION_ERROR and the fields', async () => {
    const parsed = z
      .object({ title: z.string().min(1, 'Give it a title.'), n: z.number() })
      .safeParse({
        title: '',
        n: 'x',
      })
    const { app } = appThatThrows(parsed.error)
    const res = await app.request('/boom')
    expect(res.status).toBe(400)
    const body = errorBodySchema.parse(await res.json())
    expect(body.error.code).toBe('VALIDATION_ERROR')
    expect(body.error.fields).toMatchObject({ title: 'Give it a title.' })
    expect(Object.keys(body.error.fields ?? {})).toEqual(['title', 'n'])
  })

  it('answers anything else with INTERNAL and no detail, and logs it', async () => {
    const secretDetail = new Error('SQLITE_BUSY while writing the database file, key sk-123')
    const { app, logged } = appThatThrows(secretDetail)
    const res = await app.request('/boom')
    expect(res.status).toBe(500)
    const text = await res.text()
    expect(errorBodySchema.parse(JSON.parse(text)).error.code).toBe('INTERNAL')
    expect(text).not.toContain('SQLITE')
    expect(text).not.toContain('sk-123')
    expect(logged).toEqual([secretDetail])
  })

  it('answers an unknown path with NOT_FOUND in the same body', async () => {
    const { app } = appThatThrows(new Error('unused'))
    const res = await app.request('/nothing-here')
    expect(res.status).toBe(404)
    expect(errorBodySchema.parse(await res.json()).error.code).toBe('NOT_FOUND')
  })
})

describe('zodFields', () => {
  it('keeps the first message of each field and names nested fields with dots', () => {
    const schema = z.object({
      email: z.string().email('Not an email.').min(10, 'Too short.'),
      nested: z.object({ day: z.string().regex(/^\d+$/, 'Digits only.') }),
    })
    const result = schema.safeParse({ email: 'a', nested: { day: 'x' } })
    expect(zodFields(result.error!)).toEqual({
      email: 'Not an email.',
      'nested.day': 'Digits only.',
    })
  })

  it('names a failure of the whole value `_`', () => {
    const result = z.string().safeParse(1)
    expect(Object.keys(zodFields(result.error!))).toEqual(['_'])
  })
})
