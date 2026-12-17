import { limits } from '../../../shared/limits.ts'
import type { TaskStatusFilter } from '../../../shared/tasks.ts'
import { Button } from '../../components/ui/button.tsx'
import { Input } from '../../components/ui/input.tsx'
import { Select } from '../../components/ui/select.tsx'
import { isFiltering, noFilters } from './filters.ts'
import type { Filters } from './filters.ts'
import { priorityOptions } from './priority.ts'

const statusOptions = [
  { value: 'open', label: 'Open' },
  { value: 'done', label: 'Completed' },
  { value: 'all', label: 'All' },
]

export function FilterBar({
  filters,
  onChange,
}: {
  filters: Filters
  onChange: (next: Filters) => void
}) {
  return (
    <div role="search" className="flex flex-wrap items-center gap-2">
      <Input
        type="search"
        aria-label="Search tasks"
        placeholder="Search title or notes"
        maxLength={limits.searchText}
        className="min-w-40 flex-1 max-md:basis-full"
        value={filters.q}
        onChange={(event) => onChange({ ...filters, q: event.target.value })}
      />
      <Select
        aria-label="Priority"
        className="w-36 max-md:flex-1"
        options={[{ value: 'any', label: 'Any priority' }, ...priorityOptions]}
        value={filters.priority}
        onValueChange={(value) => onChange({ ...filters, priority: value as Filters['priority'] })}
      />
      <Select
        aria-label="Status"
        className="w-32 max-md:flex-1"
        options={statusOptions}
        value={filters.status}
        onValueChange={(value) => onChange({ ...filters, status: value as TaskStatusFilter })}
      />
      {isFiltering(filters) && (
        <Button variant="ghost" onClick={() => onChange(noFilters)}>
          Clear filters
        </Button>
      )}
    </div>
  )
}
