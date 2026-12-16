import { addDays, compareDates, daysBetween } from '../../../shared/dates.ts'
import { priorityRank } from '../../../shared/tasks.ts'
import type { Task, TaskView } from '../../../shared/tasks.ts'

export interface TaskGroup {
  key: string
  title: string
  tasks: Task[]
}

const dayFormat = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})

/** A due date as a person reads it; the year is added when it is not this one. */
export function formatDay(date: string, today: string): string {
  // Read and written in UTC, so no time zone can move the day.
  const text = dayFormat.format(new Date(`${date}T00:00:00Z`))
  return date.slice(0, 4) === today.slice(0, 4) ? text : `${text} ${date.slice(0, 4)}`
}

const byPriorityThenTitle = (a: Task, b: Task): number =>
  priorityRank(b.priority) - priorityRank(a.priority) ||
  a.title.localeCompare(b.title, 'en', { sensitivity: 'base' }) ||
  compareDates(a.id, b.id)

const dateGroups = [
  { key: 'overdue', title: 'Overdue' },
  { key: 'today', title: 'Today' },
  { key: 'week', title: 'This week' },
  { key: 'later', title: 'Later' },
  { key: 'none', title: 'No date' },
]

/** "This week" is the seven days after today, not the calendar week. */
function dateGroupKey(dueDate: string | null, today: string): string {
  if (dueDate === null) return 'none'
  const days = daysBetween(today, dueDate)
  if (days < 0) return 'overdue'
  if (days === 0) return 'today'
  return days <= 7 ? 'week' : 'later'
}

function dayHeading(date: string, today: string): string {
  if (date === 'none') return 'No date'
  const day = formatDay(date, today)
  return date === addDays(today, 1) ? `Tomorrow, ${day}` : day
}

/**
 * The headed blocks of a list, empty ones left out. Upcoming has one block per day; every other
 * view groups by how close the due date is (Today only ever holds the first two).
 */
export function groupTasks(tasks: readonly Task[], view: TaskView, today: string): TaskGroup[] {
  const buckets = new Map<string, Task[]>()
  for (const task of tasks) {
    const key = view === 'upcoming' ? (task.dueDate ?? 'none') : dateGroupKey(task.dueDate, today)
    const bucket = buckets.get(key)
    if (bucket) bucket.push(task)
    else buckets.set(key, [task])
  }

  const headings =
    view === 'upcoming'
      ? [...buckets.keys()]
          .sort(compareDates)
          .map((key) => ({ key, title: dayHeading(key, today) }))
      : dateGroups

  return headings.flatMap(({ key, title }) => {
    const bucket = buckets.get(key)
    return bucket ? [{ key, title, tasks: [...bucket].sort(byPriorityThenTitle) }] : []
  })
}
