import { useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { useNavigate } from 'react-router'
import { ApiError, apiFetch } from '../../lib/api.ts'

/** The paths that end the session on this device: sign-in comes next and cached data is gone. */
export function useAccountExit() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const leave = useCallback(async () => {
    queryClient.clear()
    await navigate('/sign-in', { replace: true })
  }, [navigate, queryClient])

  /** Checks whether the current session is still live; ends the local session when it is not. */
  const checkSession = useCallback(async (): Promise<boolean> => {
    try {
      await apiFetch('/me')
      return true
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        await leave()
        return false
      }
      throw error
    }
  }, [leave])

  return { leave, checkSession }
}
