import { screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectNoViolations } from '../helpers/axe.ts'
import { fakeFetch, renderApp, signedIn, stubMatchMedia } from './foundation/helpers.tsx'
import { render } from '@testing-library/react'

beforeEach(() => {
  stubMatchMedia()
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('web smoke render', () => {
  it('renders the shell with an empty state when no feature is installed', async () => {
    renderApp({ fetch: fakeFetch({ 'GET /api/me': signedIn() }) })
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Nothing here yet' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('main')).toBeInTheDocument()
  })

  it('has no accessibility violations axe can find', async () => {
    const { container } = renderApp({ fetch: fakeFetch({ 'GET /api/me': signedIn() }) })
    await screen.findByRole('heading', { name: 'Nothing here yet' })
    await expectNoViolations(container)
  })

  it('the axe helper really fails on a broken page', async () => {
    const { container } = render(<img src="/nothing.png" />)
    await expect(expectNoViolations(container)).rejects.toThrow(/image-alt/)
  })
})
