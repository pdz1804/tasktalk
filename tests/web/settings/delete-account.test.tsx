import { screen, waitFor } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import {
  failure,
  noContent,
  openSettings,
  section,
  session,
  setUpBrowser,
  timedOut,
} from './helpers.tsx'

setUpBrowser()

const deleteSection = () => section('Delete account')
const emailBox = () => deleteSection().getByLabelText('Email')
const passwordBox = () => deleteSection().getByLabelText('Current password')

async function fill(user: UserEvent, email: string, password: string) {
  if (email) await user.type(emailBox(), email)
  if (password) await user.type(passwordBox(), password)
}

describe('delete account', () => {
  it('requires a valid email and current password before sending anything', async () => {
    const { user, fetch } = await openSettings()
    await user.click(deleteSection().getByRole('button', { name: 'Delete account' }))

    expect(emailBox()).toHaveAccessibleDescription(/email/i)
    expect(passwordBox()).toHaveAccessibleDescription('Enter your password.')
    expect(fetch.calls.filter((call) => call.method === 'POST')).toEqual([])

    await fill(user, 'not-an-address', 'old-password')
    await user.click(deleteSection().getByRole('button', { name: 'Delete account' }))
    expect(emailBox()).toHaveAccessibleDescription(/valid email/i)
    expect(fetch.calls.filter((call) => call.method === 'POST')).toEqual([])
  })

  it('shows a server email mismatch next to the email field', async () => {
    const mismatch = failure(400, 'VALIDATION_ERROR', 'The email does not match this account.', {
      email: 'Enter the email address for this account.',
    })
    const { user, fetch, router } = await openSettings({
      'POST /api/auth/account/delete': mismatch,
    })
    await fill(user, 'other@example.com', 'old-password')
    await user.click(deleteSection().getByRole('button', { name: 'Delete account' }))

    await waitFor(() =>
      expect(emailBox()).toHaveAccessibleDescription('Enter the email address for this account.'),
    )
    expect(emailBox()).toHaveFocus()
    expect(deleteSection().queryByRole('alert')).not.toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/settings')
    expect(fetch.calls.filter((call) => call.method === 'POST')).toHaveLength(1)
  })

  it('moves focus to the first invalid field after validation fails', async () => {
    const { user } = await openSettings()
    await user.click(deleteSection().getByRole('button', { name: 'Delete account' }))
    expect(emailBox()).toHaveFocus()

    await user.type(emailBox(), 'not-an-address')
    await user.type(passwordBox(), 'old-password')
    await user.click(deleteSection().getByRole('button', { name: 'Delete account' }))
    expect(emailBox()).toHaveFocus()

    await user.clear(emailBox())
    await user.type(emailBox(), 'su@example.com')
    await user.clear(passwordBox())
    await user.click(deleteSection().getByRole('button', { name: 'Delete account' }))
    expect(passwordBox()).toHaveFocus()
  })

  it('shows a wrong current password and keeps the session', async () => {
    const wrong = failure(401, 'INVALID_CREDENTIALS', 'Incorrect password.')
    const { user, router, fetch } = await openSettings({
      'POST /api/auth/account/delete': wrong,
    })
    await fill(user, 'su@example.com', 'old-password')
    await user.click(deleteSection().getByRole('button', { name: 'Delete account' }))

    expect(await deleteSection().findByRole('alert')).toHaveTextContent('Incorrect password.')
    expect(router.state.location.pathname).toBe('/settings')
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument()
    expect(emailBox()).toHaveValue('su@example.com')
    expect(passwordBox()).toHaveValue('old-password')
    expect(fetch.calls.filter((call) => call.method === 'POST')).toHaveLength(1)
  })

  it('deletes the account and returns to sign-in with cached data cleared', async () => {
    const me = session()
    const { user, router, fetch, queryClient } = await openSettings({
      'GET /api/me': me.handler,
      'POST /api/auth/account/delete': () => {
        me.end()
        return noContent()
      },
    })
    const clear = vi.spyOn(queryClient, 'clear')
    await fill(user, ' Su@Example.com ', 'old-password')
    await user.click(deleteSection().getByRole('button', { name: 'Delete account' }))

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/sign-in')
    expect(clear).toHaveBeenCalled()
    expect(fetch.calls.find((call) => call.method === 'POST')?.body).toEqual({
      email: 'su@example.com',
      currentPassword: 'old-password',
    })
    expect(document.body.textContent).not.toContain('old-password')
  })

  it('keeps typed values on a timeout and re-checks the session before resubmitting', async () => {
    const me = session()
    const { user, router, fetch } = await openSettings({
      'GET /api/me': me.handler,
      'POST /api/auth/account/delete': timedOut,
    })
    await fill(user, 'su@example.com', 'old-password')
    await user.click(deleteSection().getByRole('button', { name: 'Delete account' }))

    expect(await deleteSection().findByRole('alert')).toHaveTextContent(
      /do not know whether your account was deleted/i,
    )
    expect(emailBox()).toHaveValue('su@example.com')
    expect(passwordBox()).toHaveValue('old-password')
    expect(deleteSection().getByRole('button', { name: 'Delete account' })).toBeDisabled()
    expect(fetch.calls.filter((call) => call.method === 'POST')).toHaveLength(1)

    await user.click(deleteSection().getByRole('button', { name: 'Try again' }))
    expect(await deleteSection().findByText(/account still exists/i)).toBeInTheDocument()
    expect(fetch.calls.filter((call) => call.path === '/api/me')).toHaveLength(2)
    expect(fetch.calls.filter((call) => call.method === 'POST')).toHaveLength(1)
    expect(router.state.location.pathname).toBe('/settings')
    expect(emailBox()).toHaveValue('su@example.com')
    expect(passwordBox()).toHaveValue('old-password')
    expect(deleteSection().getByRole('button', { name: 'Delete account' })).toBeEnabled()

    await user.click(deleteSection().getByRole('button', { name: 'Delete account' }))
    await waitFor(() =>
      expect(fetch.calls.filter((call) => call.method === 'POST')).toHaveLength(2),
    )
  })

  it('returns to sign-in when the account was deleted before Try again checks the session', async () => {
    const me = session()
    const { user, router, queryClient } = await openSettings({
      'GET /api/me': me.handler,
      'POST /api/auth/account/delete': () => {
        me.end()
        return timedOut()
      },
    })
    const clear = vi.spyOn(queryClient, 'clear')
    await fill(user, 'su@example.com', 'old-password')
    await user.click(deleteSection().getByRole('button', { name: 'Delete account' }))
    await deleteSection().findByRole('alert')

    await user.click(deleteSection().getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/sign-in')
    expect(clear).toHaveBeenCalled()
  })

  it('keeps the unknown-outcome alert and adds the check failure when /me cannot be reached', async () => {
    let meCalls = 0
    const { user, fetch } = await openSettings({
      'GET /api/me': () =>
        meCalls++ === 0
          ? Response.json({ user: { id: 'u1', email: 'su@example.com' } })
          : failure(500, 'INTERNAL', 'Server error.')(),
      'POST /api/auth/account/delete': timedOut,
    })
    await fill(user, 'su@example.com', 'old-password')
    await user.click(deleteSection().getByRole('button', { name: 'Delete account' }))
    await deleteSection().findByRole('alert')

    await user.click(deleteSection().getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      const alert = deleteSection().getByRole('alert')
      expect(alert).toHaveTextContent(/do not know whether your account was deleted/i)
      expect(alert).toHaveTextContent('Could not check your session. Try again.')
    })
    expect(deleteSection().getByRole('button', { name: 'Try again' })).toBeEnabled()
    expect(deleteSection().getByRole('button', { name: 'Delete account' })).toBeDisabled()
    expect(emailBox()).toHaveValue('su@example.com')
    expect(passwordBox()).toHaveValue('old-password')
    expect(fetch.calls.filter((call) => call.method === 'POST')).toHaveLength(1)
  })
})
