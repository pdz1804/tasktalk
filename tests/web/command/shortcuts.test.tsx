import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CommandFeature } from '../../../src/web/features/command/command.tsx'
import { dialogBus } from '../../../src/web/lib/dialog-bus.ts'
import type { Feature } from '../../../src/web/registry.ts'
import {
  fakeFetch,
  renderApp,
  signedIn,
  stubBrowserApis,
  stubMatchMedia,
} from '../foundation/helpers.tsx'

const feature: Feature = {
  routes: [{ path: '/', element: <h1>Tasks</h1> }],
  overlays: CommandFeature,
}
const features = { './features/command-test/index.ts': feature }

beforeEach(() => {
  stubMatchMedia()
  stubBrowserApis()
})
afterEach(() => {
  dialogBus.close()
})

describe('command shortcuts', () => {
  it('opens palette with Ctrl+K and closes it with Escape', async () => {
    const user = userEvent.setup()
    renderApp({ features, fetch: fakeFetch({ 'GET /api/me': signedIn() }) })
    await screen.findByRole('heading', { name: 'Tasks' })
    await user.keyboard('{Control>}k{/Control}')
    expect(await screen.findByRole('dialog', { name: 'Command palette' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('does not trigger letter shortcuts while typing or while a dialog is open', async () => {
    const user = userEvent.setup()
    renderApp({ features, fetch: fakeFetch({ 'GET /api/me': signedIn() }) })
    await screen.findByRole('heading', { name: 'Tasks' })
    const input = document.createElement('input')
    document.body.append(input)
    await user.click(input)
    await user.keyboard('n')
    expect(dialogBus.get()).toBeNull()
    input.remove()
    dialogBus.open({ kind: 'confirm', title: 'Confirm?', confirmLabel: 'OK', onConfirm: () => {} })
    await user.keyboard('n')
    expect(dialogBus.get()?.kind).toBe('confirm')
  })
})
