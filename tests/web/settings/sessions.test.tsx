import { act, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { signedIn } from '../foundation/helpers.tsx'
import {
  failure,
  noContent,
  openSettings,
  section,
  session,
  sessionsFixture,
  setUpBrowser,
  timedOut,
} from './helpers.tsx'

setUpBrowser()

const sessionsSection = () => section('Sessions')
const sessionItems = async () =>
  within(await sessionsSection().findByRole('list', { name: 'Sessions' })).getAllByRole('listitem')

describe('sessions', () => {
  it('lists live sessions with creation, last renewal and the current marker', async () => {
    await openSettings()
    const items = await sessionItems()
    expect(items).toHaveLength(2)

    const current = within(items[0]!)
    const other = within(items[1]!)
    expect(current.getByText('Current')).toBeInTheDocument()
    expect(current.getByText(/Current session/)).toBeInTheDocument()
    expect(other.queryByText('Current')).not.toBeInTheDocument()

    const currentTimes = items[0]!.querySelectorAll('time')
    expect(currentTimes).toHaveLength(2)
    expect(currentTimes[0]).toHaveAttribute('datetime', sessionsFixture[0]!.createdAt)
    expect(currentTimes[1]).toHaveAttribute('datetime', sessionsFixture[0]!.renewedAt)
    expect(current.getByText(/Created/)).toBeInTheDocument()
    expect(current.getByText(/Last renewed/)).toBeInTheDocument()

    const otherTimes = items[1]!.querySelectorAll('time')
    expect(otherTimes[0]).toHaveAttribute('datetime', sessionsFixture[1]!.createdAt)
    expect(otherTimes[1]).toHaveAttribute('datetime', sessionsFixture[1]!.renewedAt)
  })

  it('revokes another session and refreshes the list', async () => {
    let sessions = [...sessionsFixture]
    const { user, fetch, router } = await openSettings({
      'GET /api/auth/sessions': () => Response.json({ sessions }),
      'DELETE /api/auth/sessions/s-other': () => {
        sessions = sessions.filter((entry) => entry.id !== 's-other')
        return noContent()
      },
    })
    const items = await sessionItems()
    await user.click(within(items[1]!).getByRole('button', { name: /revoke/i }))

    expect(await sessionsSection().findByText('Session revoked.')).toBeInTheDocument()
    expect(fetch.calls.some((call) => call.path === '/api/auth/sessions/s-other')).toBe(true)
    expect(fetch.calls.find((call) => call.path === '/api/auth/sessions/s-other')?.method).toBe(
      'DELETE',
    )
    await waitFor(() =>
      expect(screen.getByRole('list', { name: 'Sessions' }).querySelectorAll('li')).toHaveLength(1),
    )
    expect(router.state.location.pathname).toBe('/settings')
  })

  it('revokes the current session and follows the existing sign-in path', async () => {
    const me = session()
    const { user, router, queryClient } = await openSettings({
      'GET /api/me': me.handler,
      'DELETE /api/auth/sessions/s-current': () => {
        me.end()
        return noContent()
      },
    })
    const clear = vi.spyOn(queryClient, 'clear')
    const items = await sessionItems()
    const current = items.find((item) => item.textContent?.includes('Current session'))
    expect(current).toBeDefined()
    await user.click(within(current!).getByRole('button', { name: 'Revoke current session' }))

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/sign-in')
    expect(clear).toHaveBeenCalled()
    expect(screen.queryByRole('heading', { level: 1, name: 'Settings' })).not.toBeInTheDocument()
  })

  it('keeps the list and re-checks the session after a revoke timeout', async () => {
    const me = session()
    const { user, fetch, router } = await openSettings({
      'GET /api/me': me.handler,
      'DELETE /api/auth/sessions/s-other': timedOut,
    })
    const items = await sessionItems()
    await user.click(within(items[1]!).getByRole('button', { name: /revoke/i }))

    expect(await sessionsSection().findByRole('alert')).toHaveTextContent(
      /do not know whether that session was revoked/i,
    )
    expect(fetch.calls.filter((call) => call.method === 'DELETE')).toHaveLength(1)
    const remaining = await sessionItems()
    expect(within(remaining[0]!).getByRole('button', { name: /revoke/i })).toBeEnabled()

    await user.click(sessionsSection().getByRole('button', { name: 'Try again' }))
    expect(await sessionsSection().findByText(/still listed/i)).toBeInTheDocument()
    expect(fetch.calls.filter((call) => call.path === '/api/me')).toHaveLength(2)
    expect(fetch.calls.filter((call) => call.path === '/api/auth/sessions')).toHaveLength(2)
    expect(fetch.calls.filter((call) => call.method === 'DELETE')).toHaveLength(1)
    expect(router.state.location.pathname).toBe('/settings')
  })

  it('keeps the unknown outcome and adds the re-check failure when the sessions cannot be refreshed', async () => {
    const me = session()
    let sessionsCalls = 0
    const { user, fetch } = await openSettings({
      'GET /api/me': me.handler,
      'GET /api/auth/sessions': () => {
        sessionsCalls += 1
        return sessionsCalls === 1 ? Response.json({ sessions: sessionsFixture }) : timedOut()
      },
      'DELETE /api/auth/sessions/s-other': timedOut,
    })
    const items = await sessionItems()
    await user.click(within(items[1]!).getByRole('button', { name: /revoke/i }))
    await sessionsSection().findByRole('alert')

    await user.click(sessionsSection().getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      const alert = sessionsSection().getByRole('alert')
      expect(alert).toHaveTextContent(/do not know whether that session was revoked/i)
      expect(alert).toHaveTextContent('Could not refresh your sessions. Try again.')
      expect(alert).not.toHaveTextContent(/Could not check your sessions/i)
      expect(alert).not.toHaveTextContent(/Try again\. Try again/)
    })
    expect(sessionsSection().getAllByRole('alert')).toHaveLength(1)
    expect(
      sessionsSection().queryByRole('heading', { name: 'Could not load your sessions' }),
    ).not.toBeInTheDocument()
    expect(sessionsSection().getAllByRole('button', { name: 'Try again' })).toHaveLength(1)
    expect(sessionsSection().getByRole('button', { name: 'Try again' })).toBeEnabled()
    expect(await sessionItems()).toHaveLength(2)
    expect(fetch.calls.filter((call) => call.method === 'DELETE')).toHaveLength(1)
    expect(fetch.calls.filter((call) => call.path === '/api/me')).toHaveLength(2)
    expect(sessionsCalls).toBe(2)
  })

  it('keeps the unknown outcome and adds the check failure when /me cannot be reached', async () => {
    let meCalls = 0
    const { user, fetch } = await openSettings({
      'GET /api/me': (request) => {
        meCalls += 1
        return meCalls === 1
          ? signedIn('su@example.com')(request)
          : failure(500, 'INTERNAL', 'Server error.')()
      },
      'DELETE /api/auth/sessions/s-other': timedOut,
    })
    const items = await sessionItems()
    await user.click(within(items[1]!).getByRole('button', { name: /revoke/i }))
    await sessionsSection().findByRole('alert')

    await user.click(sessionsSection().getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      const alert = sessionsSection().getByRole('alert')
      expect(alert).toHaveTextContent(/do not know whether that session was revoked/i)
      expect(alert).toHaveTextContent('Could not check your sessions. Try again.')
      expect(alert).not.toHaveTextContent(/Could not refresh your sessions/i)
    })
    expect(sessionsSection().getAllByRole('alert')).toHaveLength(1)
    expect(sessionsSection().getByRole('button', { name: 'Try again' })).toBeEnabled()
    expect(fetch.calls.filter((call) => call.path === '/api/me')).toHaveLength(2)
  })

  it('disables revoke while a retry check is running', async () => {
    let releaseMe: (response: Response) => void = () => {}
    const pendingMe = new Promise<Response>((resolve) => {
      releaseMe = resolve
    })
    let meCalls = 0
    const { user } = await openSettings({
      'GET /api/me': (request) => {
        meCalls += 1
        return meCalls === 1
          ? signedIn('su@example.com')(request)
          : (pendingMe as unknown as Response)
      },
      'DELETE /api/auth/sessions/s-other': timedOut,
    })
    const items = await sessionItems()
    await user.click(within(items[1]!).getByRole('button', { name: /revoke/i }))
    await sessionsSection().findByRole('alert')
    await user.click(sessionsSection().getByRole('button', { name: 'Try again' }))

    expect(await sessionsSection().findByRole('button', { name: 'Checking…' })).toBeDisabled()
    const revokes = sessionsSection().getAllByRole('button', { name: /revoke/i })
    expect(revokes.length).toBeGreaterThan(0)
    for (const button of revokes) expect(button).toBeDisabled()

    await act(async () => {
      releaseMe(Response.json({ user: { id: 'u1', email: 'su@example.com' } }))
    })
    expect(await sessionsSection().findByText(/still listed/i)).toBeInTheDocument()
    for (const button of sessionsSection().getAllByRole('button', { name: /revoke/i })) {
      expect(button).toBeEnabled()
    }
  })

  it('returns to sign-in when the session ended before a revoke timeout check', async () => {
    const me = session()
    const { user, router, queryClient } = await openSettings({
      'GET /api/me': me.handler,
      'DELETE /api/auth/sessions/s-current': () => {
        me.end()
        return timedOut()
      },
    })
    const clear = vi.spyOn(queryClient, 'clear')
    const items = await sessionItems()
    const current = items.find((item) => item.textContent?.includes('Current session'))
    await user.click(within(current!).getByRole('button', { name: 'Revoke current session' }))
    await sessionsSection().findByRole('alert')

    await user.click(sessionsSection().getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/sign-in')
    expect(clear).toHaveBeenCalled()
  })

  it('offers a safe retry when sessions could not be loaded', async () => {
    const serverError = failure(500, 'INTERNAL', 'Server error.')
    let fail = true
    const { user, fetch } = await openSettings({
      'GET /api/auth/sessions': () =>
        fail ? serverError() : Response.json({ sessions: sessionsFixture }),
    })
    expect(await sessionsSection().findByRole('alert')).toHaveTextContent(
      /Could not load your sessions/,
    )
    const before = fetch.calls.filter((call) => call.path === '/api/auth/sessions').length
    fail = false
    await user.click(sessionsSection().getByRole('button', { name: 'Try again' }))
    expect(await sessionItems()).toHaveLength(2)
    expect(fetch.calls.filter((call) => call.path === '/api/auth/sessions').length).toBeGreaterThan(
      before,
    )
  })
})
