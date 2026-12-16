import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { userSchema } from '../../shared/user.ts'
import { apiFetch } from './api.ts'
import { queryKeys } from './query.ts'

const meSchema = z.object({ user: userSchema })

/** The signed-in person. A 401 here is how the app learns there is no session. */
export function useMe() {
  return useQuery({
    queryKey: queryKeys.me,
    queryFn: async () => meSchema.parse(await apiFetch('/me')).user,
    staleTime: 5 * 60_000,
  })
}
