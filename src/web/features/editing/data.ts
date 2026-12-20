import { useQuery } from '@tanstack/react-query'
import { api, unwrap } from '../../lib/api.ts'
import { queryKeys } from '../../lib/query.ts'

export function useProjects() {
  return useQuery({
    queryKey: queryKeys.projects.all,
    queryFn: async () => unwrap(await api.api.projects.$get()),
    // A dialog must not call a project missing because an older answer did not have it yet.
    refetchOnMount: 'always',
  })
}

export function useLabels() {
  return useQuery({
    queryKey: queryKeys.labels.all,
    queryFn: async () => unwrap(await api.api.labels.$get()),
  })
}

export const taskKey = (id: string) => [...queryKeys.tasks.all, 'detail', id]

export const subtasksKey = (taskId: string) => [...taskKey(taskId), 'subtasks']

/** One task, asked anew each time its dialog opens so the form never starts from an old copy. */
export function useTask(id: string) {
  return useQuery({
    queryKey: taskKey(id),
    queryFn: async () => unwrap(await api.api.tasks[':id'].$get({ param: { id } })),
    gcTime: 0,
  })
}

/** The checklist of a task, read from the server whenever its dialog opens. */
export function useSubtasks(taskId: string) {
  return useQuery({
    queryKey: subtasksKey(taskId),
    queryFn: async () =>
      unwrap(await api.api.tasks[':taskId'].subtasks.$get({ param: { taskId } })),
    gcTime: 0,
  })
}
