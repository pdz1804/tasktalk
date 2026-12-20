import type { FieldErrors } from '../../../shared/errors.ts'
import { ApiError } from '../../lib/api.ts'

export const isTimeout = (error: unknown): boolean =>
  error instanceof ApiError && error.code === 'TIMEOUT'

export const messageOf = (error: unknown): string =>
  error instanceof ApiError ? error.message : 'Something went wrong. Try again.'

const ROW_KEY = /^(projects|labels|tasks)\.(\d+)(?:\.(.+))?$/

export interface ImportErrorRow {
  key: string
  text: string
}

/** Turns server field keys such as `tasks.3.title` into messages that name the collection and row. */
export function describeImportFields(fields: FieldErrors): ImportErrorRow[] {
  return Object.entries(fields).map(([key, message]) => {
    const row = ROW_KEY.exec(key)
    if (row) {
      const [, collection, index, detail] = row
      const suffix = detail ? ` (${detail})` : ''
      return { key, text: `${collection} row ${index}${suffix}: ${message}` }
    }
    if (key === 'file') return { key, text: `File: ${message}` }
    return { key, text: `${key}: ${message}` }
  })
}
