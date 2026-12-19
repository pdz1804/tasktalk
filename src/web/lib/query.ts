import { QueryClient } from '@tanstack/react-query'
import { ApiError } from './api.ts'

/** Keys of the server data the app caches. Counts sit under `tasks` so a task change reaches them. */
export const queryKeys = {
  me: ['me'] as const,
  tasks: {
    all: ['tasks'] as const,
    list: (params: unknown) => ['tasks', 'list', params] as const,
    counts: ['tasks', 'counts'] as const,
  },
  projects: { all: ['projects'] as const },
  labels: { all: ['labels'] as const },
}

/** A refused request will be refused again; only a server fault or a lost network is worth a retry. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.code === 'TIMEOUT') return false
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false
  return failureCount < 2
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: shouldRetry, refetchOnWindowFocus: false, staleTime: 15_000 },
    },
  })
}

export const queryClient = createQueryClient()

/**
 * Refreshes everything a task change can touch: tasks, projects (open counts), labels and the
 * sidebar counts. A chat receipt and a dialog save both call this, then the list shows the database.
 */
export function invalidateAll(client: QueryClient = queryClient): Promise<unknown> {
  return Promise.all([
    client.invalidateQueries({ queryKey: queryKeys.tasks.all }),
    client.invalidateQueries({ queryKey: queryKeys.tasks.counts }),
    client.invalidateQueries({ queryKey: queryKeys.projects.all }),
    client.invalidateQueries({ queryKey: queryKeys.labels.all }),
  ])
}

/** Makes the next look at who is signed in ask the server again, as after signing in or up. */
export function invalidateMe(client: QueryClient = queryClient): Promise<void> {
  return client.invalidateQueries({ queryKey: queryKeys.me })
}
