import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { routes as settingsRoutes } from '../../../src/web/features/settings/index.ts'
import { expectNoViolations } from '../../helpers/axe.ts'
import { sessionGone, stubMatchMedia } from '../foundation/helpers.tsx'
import { LAZY_ROUTE_TIMEOUT, openSettings, setUp, setUpBrowser } from './helpers.tsx'

setUpBrowser()

describe('settings route', () => {
  it('is registered as a protected route and shows every section', async () => {
    expect(settingsRoutes).toHaveLength(1)
    expect(settingsRoutes[0]?.path).toBe('/settings')
    expect(settingsRoutes[0]?.public).toBeUndefined()
    const { fetch } = await openSettings()
    for (const name of ['Change password', 'Sessions', 'Delete account', 'Data']) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument()
    }
    expect(await screen.findByRole('list', { name: 'Sessions' })).toBeInTheDocument()
    expect(fetch.calls.map((call) => call.path)).toContain('/api/auth/sessions')
  })

  it('sends a person without a session to sign-in', async () => {
    const { router } = setUp({ 'GET /api/me': sessionGone }, '/settings')
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/sign-in')
  })

  it('is linked from the account menu', async () => {
    const { user, router } = setUp({}, '/')
    await screen.findByRole('heading', { name: 'Home screen' })
    await user.click(await screen.findByRole('button', { name: 'su@example.com' }))
    const menu = await screen.findByRole('menu')
    await user.click(within(menu).getByRole('menuitem', { name: 'Settings' }))
    expect(
      await screen.findByRole(
        'heading',
        { level: 1, name: 'Settings' },
        { timeout: LAZY_ROUTE_TIMEOUT },
      ),
    ).toBeInTheDocument()
    await waitFor(() => expect(router.state.location.pathname).toBe('/settings'))
  })

  it('uses password inputs with the right autocomplete hints', async () => {
    await openSettings()
    const current = screen.getAllByLabelText('Current password', { selector: 'input' })
    expect(current).toHaveLength(2)
    for (const input of current) {
      expect(input).toHaveAttribute('type', 'password')
      expect(input).toHaveAttribute('autocomplete', 'current-password')
    }
    const fresh = screen.getByLabelText('New password')
    expect(fresh).toHaveAttribute('type', 'password')
    expect(fresh).toHaveAttribute('autocomplete', 'new-password')
    expect(screen.getByLabelText('Import file')).toHaveAttribute('type', 'file')
    expect(screen.getByLabelText('Email')).toHaveAttribute('autocomplete', 'email')
  })
})

describe.each([false, true])('accessibility (%s dark)', (dark) => {
  it('has no violations in the settings screen', async () => {
    stubMatchMedia({ width: 1280, dark })
    const { container } = setUp()
    await screen.findByRole(
      'heading',
      { level: 1, name: 'Settings' },
      { timeout: LAZY_ROUTE_TIMEOUT },
    )
    await screen.findByRole('list', { name: 'Sessions' }, { timeout: LAZY_ROUTE_TIMEOUT })
    expect(document.documentElement.classList.contains('dark')).toBe(dark)
    await expectNoViolations(container)
  })
})
