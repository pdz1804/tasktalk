import { describe, expect, it } from 'vitest'
import {
  addDays,
  compareDates,
  daysBetween,
  isValidDate,
  localDate,
  startOfWeek,
} from '../../src/shared/dates.ts'
import {
  AppError,
  errorBody,
  errorBodySchema,
  errorCodes,
  errorStatus,
} from '../../src/shared/errors.ts'
import { userSchema } from '../../src/shared/user.ts'

describe('error codes', () => {
  it('lists every code of the architecture overview with its status', () => {
    expect(errorStatus).toEqual({
      VALIDATION_ERROR: 400,
      UNAUTHENTICATED: 401,
      INVALID_CREDENTIALS: 401,
      FORBIDDEN_ORIGIN: 403,
      PROTECTED: 403,
      NOT_FOUND: 404,
      EMAIL_TAKEN: 409,
      LIMIT_REACHED: 409,
      CONFLICT: 409,
      PAYLOAD_TOO_LARGE: 413,
      RATE_LIMITED: 429,
      INTERNAL: 500,
      MODEL_ERROR: 502,
      MODEL_NOT_CONFIGURED: 503,
    })
    expect(errorCodes).toHaveLength(14)
  })

  it('builds a body the schema accepts, with and without fields', () => {
    const plain = errorBody('NOT_FOUND', 'No such task.')
    expect(plain).toEqual({ error: { code: 'NOT_FOUND', message: 'No such task.' } })
    expect(errorBodySchema.parse(plain)).toEqual(plain)

    const withFields = errorBody('VALIDATION_ERROR', 'Check the form.', { email: 'Not an email.' })
    expect(errorBodySchema.parse(withFields).error.fields).toEqual({ email: 'Not an email.' })
  })

  it('refuses a body with an unknown code or no message', () => {
    expect(errorBodySchema.safeParse({ error: { code: 'BOOM', message: 'x' } }).success).toBe(false)
    expect(errorBodySchema.safeParse({ error: { code: 'NOT_FOUND' } }).success).toBe(false)
    expect(errorBodySchema.safeParse({ code: 'NOT_FOUND', message: 'x' }).success).toBe(false)
  })

  it('AppError carries its status and body', () => {
    const error = new AppError('EMAIL_TAKEN', 'Taken.', { email: 'Already used.' })
    expect(error).toBeInstanceOf(Error)
    expect(error.status).toBe(409)
    expect(error.toBody()).toEqual({
      error: { code: 'EMAIL_TAKEN', message: 'Taken.', fields: { email: 'Already used.' } },
    })
  })
})

describe('dates', () => {
  it('takes the local calendar day, not the UTC one', () => {
    expect(localDate(new Date(2026, 11, 16, 23, 59))).toBe('2026-12-16')
    expect(localDate(new Date(2026, 0, 1, 0, 0))).toBe('2026-01-01')
  })

  it('accepts real days and refuses the rest', () => {
    for (const ok of ['2026-12-16', '2024-02-29', '2000-02-29']) expect(isValidDate(ok)).toBe(true)
    for (const bad of [
      '2026-02-30',
      '2025-02-29',
      '1900-02-29',
      'tomorrow',
      '2026-1-1',
      '2026-13-01',
      '2026-00-10',
      '2026-12-32',
      ' 2026-12-16',
      '2026-12-16T00:00',
      '',
    ]) {
      expect(isValidDate(bad), bad).toBe(false)
    }
  })

  it('adds days across month, year and leap-day borders', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29')
    expect(addDays('2026-12-16', 0)).toBe('2026-12-16')
    expect(addDays('2026-12-16', 14)).toBe('2026-12-30')
  })

  it('refuses to do arithmetic on a text that is not a date', () => {
    expect(() => addDays('2026-02-30', 1)).toThrow(RangeError)
    expect(() => daysBetween('soon', '2026-12-16')).toThrow(RangeError)
  })

  it('counts whole days between two dates, also over a year border', () => {
    expect(daysBetween('2026-12-16', '2026-12-16')).toBe(0)
    expect(daysBetween('2026-12-16', '2026-12-19')).toBe(3)
    expect(daysBetween('2026-12-16', '2026-12-10')).toBe(-6)
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1)
  })

  it('orders dates by their text', () => {
    expect(['2027-01-01', '2026-12-31', '2026-02-01'].sort(compareDates)).toEqual([
      '2026-02-01',
      '2026-12-31',
      '2027-01-01',
    ])
    expect(compareDates('2026-12-16', '2026-12-16')).toBe(0)
  })

  it('finds the Monday of the week', () => {
    expect(startOfWeek('2026-12-16')).toBe('2026-12-14') // a Wednesday
    expect(startOfWeek('2026-12-14')).toBe('2026-12-14') // the Monday itself
    expect(startOfWeek('2026-12-20')).toBe('2026-12-14') // the Sunday
    expect(startOfWeek('2027-01-01')).toBe('2026-12-28') // across the year border
  })
})

describe('user shape', () => {
  it('holds an id and an email and nothing else', () => {
    expect(userSchema.parse({ id: 'u1', email: 'ana@example.org', passwordHash: 'x' })).toEqual({
      id: 'u1',
      email: 'ana@example.org',
    })
  })

  it('refuses a missing or empty field', () => {
    expect(userSchema.safeParse({ id: 'u1' }).success).toBe(false)
    expect(userSchema.safeParse({ id: '', email: 'ana@example.org' }).success).toBe(false)
  })
})
