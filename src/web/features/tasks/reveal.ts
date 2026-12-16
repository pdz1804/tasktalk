import type { TaskStatusFilter } from '../../../shared/tasks.ts'

/** What a page is told, in its history entry, when it is opened to show one task. */
export interface Reveal {
  taskId: string
  status: TaskStatusFilter
}

export function revealOf(state: unknown): Reveal | undefined {
  const reveal = (state as { reveal?: Reveal } | null)?.reveal
  return typeof reveal?.taskId === 'string' ? reveal : undefined
}

const listeners = new Set<(taskId: string) => void>()

/** For a person asking to see a task. A task the page already shows needs nothing from here. */
export function showTask(taskId: string): void {
  listeners.forEach((listener) => listener(taskId))
}

export function onShowTask(listener: (taskId: string) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
