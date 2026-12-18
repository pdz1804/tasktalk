import type { Label } from '../../../src/shared/labels.ts'
import type { Project } from '../../../src/shared/projects.ts'
import type { Task } from '../../../src/shared/tasks.ts'

const stamp = '2026-01-01T00:00:00.000Z'

export function makeTask(over: Partial<Task> = {}): Task {
  return {
    id: 't1',
    projectId: 'inbox-id',
    projectName: 'Inbox',
    title: 'Pay rent',
    notes: null,
    dueDate: null,
    priority: 'medium',
    status: 'open',
    completedAt: null,
    createdAt: stamp,
    updatedAt: stamp,
    labels: [],
    recurrence: null,
    subtaskCount: 0,
    doneSubtaskCount: 0,
    ...over,
  }
}

export const projects: Project[] = [
  { id: 'inbox-id', name: 'Inbox', isInbox: true, createdAt: stamp, openCount: 2 },
  { id: 'p1', name: 'Home', isInbox: false, createdAt: stamp, openCount: 3 },
]

export const labels: Label[] = [{ id: 'l1', name: 'errand', createdAt: stamp, openCount: 1 }]
