// A due date is a calendar day written `YYYY-MM-DD` and taken from the browser's local date.
// All arithmetic below goes through UTC midnight so a daylight-saving change never moves a day.

import type { RecurrenceRule } from './recurrence.ts'

const DAY_MS = 86_400_000
const MIN_YEAR = 1900
const MAX_YEAR = 2100
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

/** The local calendar day of `now` as `YYYY-MM-DD`. */
export function localDate(now: Date = new Date()): string {
  return format(now.getFullYear(), now.getMonth() + 1, now.getDate())
}

/** True for a real calendar day of the years 1900 to 2100 in the strict `YYYY-MM-DD` form (`2026-02-30`, `2026-1-1` and `0000-01-01` are not). */
export function isValidDate(value: string): boolean {
  return parse(value) !== null
}

/** The day `days` after `date` (before it when negative). Throws on a text that is not a date. */
export function addDays(date: string, days: number): string {
  const ms = toUtcMs(date)
  const moved = new Date(ms + days * DAY_MS)
  return format(moved.getUTCFullYear(), moved.getUTCMonth() + 1, moved.getUTCDate())
}

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / DAY_MS)
}

/** Sorts and compares `YYYY-MM-DD` texts; the text order is the calendar order. */
export function compareDates(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** The Monday on or before `date`, the first day of the week used for the "This week" group. */
export function startOfWeek(date: string): string {
  const weekday = new Date(toUtcMs(date)).getUTCDay()
  return addDays(date, -((weekday + 6) % 7))
}

/** The next occurrence after the stored due date, or null beyond the supported calendar. */
export function nextRecurrenceDate(dueDate: string, rule: RecurrenceRule): string | null {
  const date = new Date(toUtcMs(dueDate))
  switch (rule.kind) {
    case 'daily':
      date.setUTCDate(date.getUTCDate() + 1)
      break
    case 'interval':
      date.setUTCDate(date.getUTCDate() + rule.days)
      break
    case 'weekdays':
    case 'weekly': {
      const weekdays = rule.kind === 'weekdays' ? [1, 2, 3, 4, 5] : rule.weekdays
      const weekday = date.getUTCDay() || 7
      // A match on the anchor weekday is seven days away because the successor must follow it.
      const days = Math.min(...weekdays.map((day) => ((day - weekday + 6) % 7) + 1))
      if (!Number.isFinite(days)) throw new RangeError('A weekly rule needs at least one weekday.')
      date.setUTCDate(date.getUTCDate() + days)
      break
    }
    case 'monthly':
      // Day zero of the following month gives the target month's actual length.
      date.setUTCMonth(date.getUTCMonth() + 2, 0)
      date.setUTCDate(Math.min(rule.day, date.getUTCDate()))
      break
  }
  const year = date.getUTCFullYear()
  return year > MAX_YEAR ? null : format(year, date.getUTCMonth() + 1, date.getUTCDate())
}

export function isValidTimeZone(value: string): boolean {
  // Accept IANA-style identifiers so Intl's offset support cannot admit non-region values.
  if (value !== 'UTC' && !/^[A-Za-z0-9._+-]+(?:\/[A-Za-z0-9._+-]+)+$/.test(value)) return false
  try {
    new Intl.DateTimeFormat('en', { timeZone: value })
    return true
  } catch {
    return false
  }
}

function format(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function parse(value: string): { year: number; month: number; day: number } | null {
  const match = DATE_PATTERN.exec(value)
  if (!match) return null
  const year = Number(match[1])
  if (year < MIN_YEAR || year > MAX_YEAR) return null
  const month = Number(match[2])
  const day = Number(match[3])
  const probe = new Date(Date.UTC(year, month - 1, day))
  probe.setUTCFullYear(year)
  const real =
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  return real ? { year, month, day } : null
}

function toUtcMs(date: string): number {
  const parts = parse(date)
  if (!parts) throw new RangeError(`not a YYYY-MM-DD date: ${date}`)
  const probe = new Date(Date.UTC(2000, parts.month - 1, parts.day))
  probe.setUTCFullYear(parts.year)
  return probe.getTime()
}
