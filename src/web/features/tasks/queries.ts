import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { ListTasksQuery } from '../../../shared/tasks.ts'
import { api, unwrap } from '../../lib/api.ts'
import { queryKeys } from '../../lib/query.ts'

/** The lists of every view and filter, under one prefix so a change can reach all of them. */
export const taskListsKey = [...queryKeys.tasks.all, 'list'] as const

export function useTaskList(params: ListTasksQuery, enabled = true) {
  return useQuery({
    queryKey: queryKeys.tasks.list(params),
    queryFn: async () => unwrap(await api.api.tasks.$get({ query: params })),
    // Keeps the rows on screen while the next search or filter is on its way.
    placeholderData: keepPreviousData,
    enabled,
  })
}

export function useTaskCounts(today: string, timeZone: string) {
  return useQuery({
    queryKey: [...queryKeys.tasks.counts, today, timeZone],
    queryFn: async () => unwrap(await api.api.tasks.counts.$get({ query: { today, timeZone } })),
    placeholderData: keepPreviousData,
  })
}

export function useProjects() {
  return useQuery({
    queryKey: queryKeys.projects.all,
    queryFn: async () => unwrap(await api.api.projects.$get()),
  })
}

export function useLabels() {
  return useQuery({
    queryKey: queryKeys.labels.all,
    queryFn: async () => unwrap(await api.api.labels.$get()),
  })
}
