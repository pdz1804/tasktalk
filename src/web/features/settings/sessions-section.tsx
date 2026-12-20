import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleAlert } from 'lucide-react'
import { useState } from 'react'
import { z } from 'zod'
import { sessionSchema } from '../../../shared/auth.ts'
import { ErrorState } from '../../components/empty-state.tsx'
import { Button } from '../../components/ui/button.tsx'
import { ApiError, apiFetch } from '../../lib/api.ts'
import { isTimeout, messageOf } from './errors.ts'
import { SettingsSection } from './section.tsx'
import { useAccountExit } from './use-account.ts'

export const sessionsKey = ['account', 'sessions'] as const

const sessionsResponseSchema = z.object({ sessions: z.array(sessionSchema) })
type Session = z.infer<typeof sessionSchema>

function useSessions() {
  return useQuery({
    queryKey: sessionsKey,
    queryFn: async () => sessionsResponseSchema.parse(await apiFetch('/auth/sessions')),
  })
}

function formatTime(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString()
}

interface RevokeFailure {
  session: Session
  message: string
  unknown: boolean
  retry?: string
}

export function SessionsSection() {
  const queryClient = useQueryClient()
  const sessions = useSessions()
  const { leave, checkSession } = useAccountExit()
  const [revoking, setRevoking] = useState<string | null>(null)
  const [failure, setFailure] = useState<RevokeFailure | null>(null)
  const [notice, setNotice] = useState<string | undefined>()
  const [checking, setChecking] = useState(false)

  async function revoke(session: Session) {
    if (revoking !== null || checking) return
    setRevoking(session.id)
    setFailure(null)
    setNotice(undefined)
    try {
      await apiFetch(`/auth/sessions/${session.id}`, { method: 'DELETE' })
    } catch (error) {
      setRevoking(null)
      if (isTimeout(error)) {
        setFailure({
          session,
          unknown: true,
          message: 'The request took too long. We do not know whether that session was revoked.',
        })
        return
      }
      if (error instanceof ApiError && error.status === 401) return
      setFailure({ session, unknown: false, message: messageOf(error) })
      await queryClient.invalidateQueries({ queryKey: sessionsKey })
      return
    }
    setRevoking(null)
    if (session.current) {
      await leave()
      return
    }
    setNotice('Session revoked.')
    await queryClient.refetchQueries({ queryKey: sessionsKey })
  }

  async function retry() {
    if (!failure?.unknown || checking) return
    const target = failure.session
    setChecking(true)
    try {
      let alive: boolean
      try {
        alive = await checkSession()
      } catch {
        setFailure({ ...failure, retry: 'Could not check your sessions. Try again.' })
        return
      }
      if (!alive) return
      try {
        await queryClient.refetchQueries({ queryKey: sessionsKey }, { throwOnError: true })
      } catch {
        setFailure({ ...failure, retry: 'Could not refresh your sessions. Try again.' })
        return
      }
      const remaining = queryClient
        .getQueryData<{ sessions: Session[] }>(sessionsKey)
        ?.sessions.some((session) => session.id === target.id)
      setFailure(null)
      setNotice(
        remaining
          ? 'That session is still listed. You can revoke it again if you still want to.'
          : 'That session is no longer listed.',
      )
    } finally {
      setChecking(false)
    }
  }

  return (
    <SettingsSection
      id="sessions-heading"
      title="Sessions"
      description="These are the live sessions for your account. Revoking the current session signs you out on this device."
    >
      {sessions.isPending && <p role="status">Loading sessions…</p>}
      {sessions.isError && !sessions.data && (
        <ErrorState
          title="Could not load your sessions"
          description={messageOf(sessions.error)}
          onRetry={() => void sessions.refetch()}
        />
      )}
      {sessions.data && (
        <ul aria-label="Sessions" className="flex flex-col gap-2">
          {sessions.data.sessions.map((session) => (
            <li
              key={session.id}
              className="flex flex-col gap-3 rounded-control border border-control p-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 flex-col gap-0.5">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {session.current ? 'Current session' : 'Session'}
                  {session.current && (
                    <span className="rounded-full border border-accent px-2 text-xs text-accent">
                      Current
                    </span>
                  )}
                </p>
                <p className="text-sm text-fg-muted">
                  Created <time dateTime={session.createdAt}>{formatTime(session.createdAt)}</time>
                </p>
                <p className="text-sm text-fg-muted">
                  Last renewed{' '}
                  <time dateTime={session.renewedAt}>{formatTime(session.renewedAt)}</time>
                </p>
              </div>
              <Button
                variant="secondary"
                disabled={revoking !== null || checking}
                aria-label={
                  session.current
                    ? 'Revoke current session'
                    : `Revoke session created ${session.createdAt}`
                }
                onClick={() => void revoke(session)}
              >
                {revoking === session.id ? 'Revoking…' : 'Revoke'}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {failure && (
        <div className="flex flex-col gap-2">
          <p
            role="alert"
            className="flex items-start gap-2 rounded-control border border-danger bg-danger-soft px-3 py-2 text-danger"
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            {failure.unknown
              ? `${failure.message} ${failure.retry ?? 'Try again to check your sessions first.'}`
              : failure.message}
          </p>
          {failure.unknown && (
            <Button
              type="button"
              variant="secondary"
              disabled={checking}
              className="self-start"
              onClick={() => void retry()}
            >
              {checking ? 'Checking…' : 'Try again'}
            </Button>
          )}
        </div>
      )}
      {notice && (
        <p role="status" className="text-fg-muted">
          {notice}
        </p>
      )}
    </SettingsSection>
  )
}
