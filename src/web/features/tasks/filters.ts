import type { Priority, TaskStatusFilter } from '../../../shared/tasks.ts'

export interface Filters {
  q: string
  priority: Priority | 'any'
  status: TaskStatusFilter
}

export const noFilters: Filters = { q: '', priority: 'any', status: 'open' }

export function isFiltering({ q, priority, status }: Filters): boolean {
  return q.trim() !== '' || priority !== 'any' || status !== 'open'
}
