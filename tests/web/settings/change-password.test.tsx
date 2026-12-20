import { screen, waitFor } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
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

const changeSection = () => section('Change password')
const currentBox = () => changeSection().getByLabelText('Current password')
const newBox = () => changeSection().getByLabelText('New password')

async function fill(user: UserEvent, current: string, next: string) {
  if (current) await user.type(currentBox(), current)
  if (next) await user.type(newBox(), next)
}

describe('change password', () => {
  it('checks the fields before sending anything', async () => {
    const { user, fetch } = await openSettings()
    await user.click(changeSection().getByRole('button', { name: 'Change password' }))

    expect(currentBox()).toHaveAccessibleDescription('Enter your password.')
    expect(newBox()).toHaveAccessibleDescription(/Use at least 8 characters\./)
    expect(fetch.calls.filter((call) => call.method === 'POST')).toEqual([])

    await fill(user, 'old-password', 'short')
    await user.click(changeSection().getByRole('button', { name: 'Change password' }))
    expect(newBox()).toHaveAccessibleDescription(/Use at least 8 characters\./)
    expect(fetch.calls.filter((call) => call.method === 'POST')).toEqual([])
  })

  it('shows a wrong current password and keeps the session', async () => {
    const wrong = failure(401, 'INVALID_CREDENTIALS', 'Incorrect password.')
    const { user, router, fetch } = await openSettings({ 'POST /api/auth/password': wrong })
    await fill(user, 'old-password', 'new-password')
    await user.click(changeSection().getByRole('button', { name: 'Change password' }))

    expect(await changeSection().findByRole('alert')).toHaveTextContent('Incorrect password.')
    expect(router.state.location.pathname).toBe('/settings')
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument()
    expect(currentBox()).toHaveValue('old-password')
    expect(newBox()).toHaveValue('new-password')
    expect(fetch.calls.filter((call) => call.method === 'POST')).toHaveLength(1)
    expect(fetch.calls.filter((call) => call.path === '/api/me')).toHaveLength(1)
  })

  it('changes the password, keeps this session and refreshes the session list', async () => {
    let sessions = [
      {
        id: 's-current',
        createdAt: '2026-12-01T10:00:00.000Z',
        renewedAt: '2026-12-19T10:00:00.000Z',
        current: true,
      },
      {
        id: 's-other',
        createdAt: '2026-11-01T09:00:00.000Z',
        renewedAt: '2026-12-18T09:00:00.000Z',
        current: false,
      },
    ]
    const { user, router, fetch } = await openSettings({
      'GET /api/auth/sessions': () => Response.json({ sessions }),
      'POST /api/auth/password': () => {
        sessions = sessions.filter((entry) => entry.current)
        return noContent()
      },
    })
    await fill(user, 'old-password', 'new-password')
    await user.click(changeSection().getByRole('button', { name: 'Change password' }))

    expect(await changeSection().findByText(/Password changed/)).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/settings')
    expect(currentBox()).toHaveValue('')
    expect(newBox()).toHaveValue('')
    expect(document.body.textContent).not.toContain('new-password')
    expect(document.body.textContent).not.toContain('old-password')

    const post = fetch.calls.find((call) => call.method === 'POST')
    expect(post).toMatchObject({
      path: '/api/auth/password',
      headers: expect.anything(),
      body: { currentPassword: 'old-password', newPassword: 'new-password' },
    })
    expect(post?.headers.get('Content-Type')).toBe('application/json')

    await waitFor(() =>
      expect(screen.getByRole('list', { name: 'Sessions' }).querySelectorAll('li')).toHaveLength(1),
    )
  })

  it('keeps typed values on a timeout and re-checks the session before resubmitting', async () => {
    const me = session()
    const { user, router, fetch, queryClient } = await openSettings({
      'GET /api/me': me.handler,
      'POST /api/auth/password': timedOut,
    })
    const clear = vi.spyOn(queryClient, 'clear')
    await fill(user, 'old-password', 'new-password')
    await user.click(changeSection().getByRole('button', { name: 'Change password' }))

    expect(await changeSection().findByRole('alert')).toHaveTextContent(
      /do not know whether your password was changed/i,
    )
    expect(currentBox()).toHaveValue('old-password')
    expect(newBox()).toHaveValue('new-password')
    expect(changeSection().getByRole('button', { name: 'Change password' })).toBeDisabled()
    expect(fetch.calls.filter((call) => call.method === 'POST')).toHaveLength(1)

    await user.click(changeSection().getByRole('button', { name: 'Try again' }))
    expect(await changeSection().findByText(/still signed in/i)).toBeInTheDocument()
    expect(fetch.calls.filter((call) => call.path === '/api/me')).toHaveLength(2)
    expect(fetch.calls.filter((call) => call.method === 'POST')).toHaveLength(1)
    expect(router.state.location.pathname).toBe('/settings')
    expect(clear).not.toHaveBeenCalled()
    expect(currentBox()).toHaveValue('old-password')
    expect(newBox()).toHaveValue('new-password')
    expect(changeSection().getByRole('button', { name: 'Change password' })).toBeEnabled()

    await user.click(changeSection().getByRole('button', { name: 'Change password' }))
    await waitFor(() =>
      expect(fetch.calls.filter((call) => call.method === 'POST')).toHaveLength(2),
    )
  })

  it('keeps the unknown-outcome alert and Try again when the re-check cannot refresh the sessions', async () => {
    const me = session()
    let sessionsCalls = 0
    const { user, fetch } = await openSettings({
      'GET /api/me': me.handler,
      'GET /api/auth/sessions': () => {
        sessionsCalls += 1
        return sessionsCalls === 1 ? Response.json({ sessions: sessionsFixture }) : timedOut()
      },
      'POST /api/auth/password': timedOut,
    })
    await fill(user, 'old-password', 'new-password')
    await user.click(changeSection().getByRole('button', { name: 'Change password' }))
    await changeSection().findByRole('alert')

    await user.click(changeSection().getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      const alert = changeSection().getByRole('alert')
      expect(alert).toHaveTextContent(/do not know whether your password was changed/i)
      expect(alert).toHaveTextContent('Could not refresh your sessions. Try again.')
      expect(alert).not.toHaveTextContent(/Could not check your session/i)
    })
    expect(changeSection().getByRole('button', { name: 'Try again' })).toBeEnabled()
    expect(changeSection().getByRole('button', { name: 'Change password' })).toBeDisabled()
    expect(currentBox()).toHaveValue('old-password')
    expect(newBox()).toHaveValue('new-password')
    expect(fetch.calls.filter((call) => call.method === 'POST')).toHaveLength(1)
  })

  it('keeps the unknown-outcome alert and adds the check failure when /me cannot be reached', async () => {
    let meCalls = 0
    const { user, fetch } = await openSettings({
      'GET /api/me': () =>
        meCalls++ === 0
          ? Response.json({ user: { id: 'u1', email: 'su@example.com' } })
          : failure(500, 'INTERNAL', 'Server error.')(),
      'POST /api/auth/password': timedOut,
    })
    await fill(user, 'old-password', 'new-password')
    await user.click(changeSection().getByRole('button', { name: 'Change password' }))
    await changeSection().findByRole('alert')

    await user.click(changeSection().getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      const alert = changeSection().getByRole('alert')
      expect(alert).toHaveTextContent(/do not know whether your password was changed/i)
      expect(alert).toHaveTextContent('Could not check your session. Try again.')
      expect(alert).not.toHaveTextContent(/Could not refresh your sessions/i)
    })
    expect(changeSection().getByRole('button', { name: 'Try again' })).toBeEnabled()
    expect(changeSection().getByRole('button', { name: 'Change password' })).toBeDisabled()
    expect(currentBox()).toHaveValue('old-password')
    expect(newBox()).toHaveValue('new-password')
    expect(fetch.calls.filter((call) => call.method === 'POST')).toHaveLength(1)
  })

  it('moves focus to the first invalid field after validation fails', async () => {
    const { user } = await openSettings()
    await user.click(changeSection().getByRole('button', { name: 'Change password' }))
    expect(currentBox()).toHaveFocus()

    await fill(user, 'old-password', 'short')
    await user.click(changeSection().getByRole('button', { name: 'Change password' }))
    expect(newBox()).toHaveFocus()
  })

  it('focuses the field the server reports as invalid', async () => {
    const invalid = failure(400, 'VALIDATION_ERROR', 'Some fields are not valid.', {
      newPassword: 'Choose another password.',
    })
    const { user } = await openSettings({ 'POST /api/auth/password': invalid })
    await fill(user, 'old-password', 'new-password')
    await user.click(changeSection().getByRole('button', { name: 'Change password' }))
    await waitFor(() => expect(newBox()).toHaveAccessibleDescription(/choose another password/i))
    expect(newBox()).toHaveFocus()
  })

  it('returns to sign-in when the session ended before Try again checks it', async () => {
    const me = session()
    const { user, router, queryClient } = await openSettings({
      'GET /api/me': me.handler,
      'POST /api/auth/password': () => {
        me.end()
        return timedOut()
      },
    })
    const clear = vi.spyOn(queryClient, 'clear')
    await fill(user, 'old-password', 'new-password')
    await user.click(changeSection().getByRole('button', { name: 'Change password' }))
    await changeSection().findByRole('alert')

    await user.click(changeSection().getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/sign-in')
    expect(clear).toHaveBeenCalled()
  })
})
