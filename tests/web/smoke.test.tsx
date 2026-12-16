import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Root } from '../../src/web/main.tsx'
import { expectNoViolations } from '../helpers/axe.ts'

describe('web smoke render', () => {
  it('renders the page with a heading', () => {
    render(<Root />)
    expect(screen.getByRole('heading', { name: 'TaskTalk' })).toBeInTheDocument()
  })

  it('has no accessibility violations axe can find', async () => {
    const { container } = render(<Root />)
    await expectNoViolations(container)
  })

  it('the axe helper really fails on a broken page', async () => {
    const { container } = render(<img src="/nothing.png" />)
    await expect(expectNoViolations(container)).rejects.toThrow(/image-alt/)
  })
})
