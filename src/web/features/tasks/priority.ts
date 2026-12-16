import { priorities } from '../../../shared/tasks.ts'
import type { Priority } from '../../../shared/tasks.ts'

const names: Record<Priority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
}

/** Highest first, as a list of choices. */
export const priorityOptions = [...priorities]
  .reverse()
  .map((value) => ({ value, label: names[value] }))

// The name of the priority is always shown beside the dot, so the colour only repeats it.
export const priorityDots: Record<Priority, string> = {
  low: 'border border-control',
  medium: 'bg-priority-medium',
  high: 'bg-priority-high',
  urgent: 'bg-priority-urgent',
}
