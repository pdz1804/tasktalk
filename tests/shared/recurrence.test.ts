import { describe, expect, it } from 'vitest'
import { nextRecurrenceDate } from '../../src/shared/dates.ts'
import { recurrenceRuleSchema, type RecurrenceRule } from '../../src/shared/recurrence.ts'
import {
  createTaskInputSchema,
  taskCountsQuerySchema,
  updateTaskInputSchema,
} from '../../src/shared/tasks.ts'

describe('recurrence rules', () => {
  it.each<RecurrenceRule>([
    { kind: 'daily' },
    { kind: 'weekdays' },
    { kind: 'weekly', weekdays: [1, 2, 3, 4, 5, 6, 7] },
    { kind: 'monthly', day: 1 },
    { kind: 'monthly', day: 31 },
    { kind: 'interval', days: 1 },
    { kind: 'interval', days: 365 },
  ])('accepts $kind rules at their limits', (rule) => {
    expect(recurrenceRuleSchema.parse(rule)).toEqual(rule)
  })

  it('sorts weekly days without changing the input', () => {
    const rule = { kind: 'weekly', weekdays: [7, 1, 3] }
    expect(recurrenceRuleSchema.parse(rule)).toEqual({ kind: 'weekly', weekdays: [1, 3, 7] })
    expect(rule.weekdays).toEqual([7, 1, 3])
  })

  it.each([
    { kind: 'yearly' },
    { kind: 'daily', days: 1 },
    { kind: 'weekdays', weekday: 1 },
    { kind: 'weekly' },
    { kind: 'weekly', weekdays: [] },
    { kind: 'weekly', weekdays: [2, 2] },
    { kind: 'weekly', weekdays: [0] },
    { kind: 'weekly', weekdays: [8] },
    { kind: 'weekly', weekdays: [1.5] },
    { kind: 'weekly', weekdays: ['1'] },
    { kind: 'weekly', weekdays: [1], days: 7 },
    { kind: 'monthly', day: 0 },
    { kind: 'monthly', day: 32 },
    { kind: 'monthly', day: 1.5 },
    { kind: 'monthly', day: 1, weekdays: [1] },
    { kind: 'interval', days: 0 },
    { kind: 'interval', days: 366 },
    { kind: 'interval', days: '7' },
    { kind: 'interval', days: 7, day: 1 },
  ])('rejects %j', (rule) => {
    expect(recurrenceRuleSchema.safeParse(rule).success).toBe(false)
  })
})

describe('task recurrence input', () => {
  const recurrence = { kind: 'daily' }

  it('requires a due date on creation when there is a rule', () => {
    expect(createTaskInputSchema.safeParse({ title: 'Water plants', recurrence }).success).toBe(
      false,
    )
    expect(
      createTaskInputSchema.safeParse({ title: 'Water plants', recurrence, dueDate: null }).success,
    ).toBe(false)
    expect(
      createTaskInputSchema.parse({ title: 'Water plants', recurrence, dueDate: '2026-12-17' })
        .recurrence,
    ).toEqual(recurrence)
    expect(
      createTaskInputSchema.parse({ title: 'Water plants', recurrence: null }).recurrence,
    ).toBeNull()
  })

  it('lets patch use the existing due date, clear a rule or clear the due date', () => {
    expect(updateTaskInputSchema.parse({ recurrence })).toEqual({ recurrence })
    expect(updateTaskInputSchema.parse({ recurrence: null })).toEqual({ recurrence: null })
    expect(updateTaskInputSchema.parse({ dueDate: null })).toEqual({ dueDate: null })
    expect(updateTaskInputSchema.safeParse({ recurrence, dueDate: null }).success).toBe(false)
  })
})

describe('next recurrence dates', () => {
  it.each<[string, RecurrenceRule, string | null]>([
    ['1900-01-01', { kind: 'daily' }, '1900-01-02'],
    ['2023-06-01', { kind: 'daily' }, '2023-06-02'],
    ['2026-03-08', { kind: 'daily' }, '2026-03-09'],
    ['2026-12-18', { kind: 'weekdays' }, '2026-12-21'],
    ['2026-12-20', { kind: 'weekdays' }, '2026-12-21'],
    ['2026-12-14', { kind: 'weekly', weekdays: [1, 3] }, '2026-12-16'],
    ['2026-12-20', { kind: 'weekly', weekdays: [7] }, '2026-12-27'],
    ['2026-12-20', { kind: 'weekly', weekdays: [3, 7] }, '2026-12-23'],
    ['2026-12-19', { kind: 'weekly', weekdays: [7, 2] }, '2026-12-20'],
    ['1900-01-31', { kind: 'monthly', day: 31 }, '1900-02-28'],
    ['2000-01-31', { kind: 'monthly', day: 31 }, '2000-02-29'],
    ['2028-02-29', { kind: 'monthly', day: 31 }, '2028-03-31'],
    ['2026-03-31', { kind: 'monthly', day: 31 }, '2026-04-30'],
    ['2026-12-01', { kind: 'monthly', day: 28 }, '2027-01-28'],
    ['2100-01-31', { kind: 'monthly', day: 31 }, '2100-02-28'],
    ['2028-02-28', { kind: 'interval', days: 2 }, '2028-03-01'],
    ['2028-01-01', { kind: 'interval', days: 365 }, '2028-12-31'],
    ['2100-12-30', { kind: 'daily' }, '2100-12-31'],
    ['2100-12-31', { kind: 'daily' }, null],
    ['2100-12-31', { kind: 'weekdays' }, null],
    ['2100-12-31', { kind: 'weekly', weekdays: [7] }, null],
    ['2100-12-31', { kind: 'monthly', day: 31 }, null],
    ['2100-12-30', { kind: 'interval', days: 2 }, null],
  ])('advances %s by %j to %s', (anchor, rule, expected) => {
    expect(nextRecurrenceDate(anchor, rule)).toBe(expected)
  })

  it.each(['1899-12-31', '1900-02-29', '2101-01-01'])('rejects the anchor %s', (anchor) => {
    expect(() => nextRecurrenceDate(anchor, { kind: 'daily' })).toThrow(RangeError)
  })
})

describe('counts query time zones', () => {
  const today = '2026-12-17'

  it('accepts a query without a time zone', () => {
    expect(taskCountsQuerySchema.parse({ today })).toEqual({ today })
  })

  it.each(['UTC', 'America/New_York', 'Asia/Ho_Chi_Minh', 'Etc/GMT+5'])(
    'accepts %s',
    (timeZone) => {
      expect(taskCountsQuerySchema.parse({ today, timeZone })).toEqual({ today, timeZone })
    },
  )

  it.each(['', ' America/New_York', 'Not/A_Zone', '+05:30', '-0500', '−05:00', null])(
    'rejects %j',
    (timeZone) => {
      expect(taskCountsQuerySchema.safeParse({ today, timeZone }).success).toBe(false)
    },
  )
})
