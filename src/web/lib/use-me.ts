import { useQuery } from '@tanstack/react-query'
import { apiFetch, loadPart } from './api.ts'
import { queryKeys } from './query.ts'

/** The signed-in person. A 401 here is how the app learns there is no session. */
export function useMe() {
  return useQuery({
    queryKey: queryKeys.me,
    queryFn: async () => {
      // Started with the request, awaited after it: a 401 must not wait on, or be hidden by, this.
      const schema = loadPart(import('../../shared/user.ts'))
      schema.catch(() => {})
      const body = await apiFetch<{ user?: unknown } | undefined>('/me')
      return (await schema).userSchema.parse(body?.user)
    },
    staleTime: 5 * 60_000,
  })
}
