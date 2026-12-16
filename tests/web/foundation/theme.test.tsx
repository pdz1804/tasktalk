import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  THEME_KEY,
  applyTheme,
  readChoice,
  resolveTheme,
  storeChoice,
} from '../../../src/web/theme/theme.ts'
import { ThemeProvider, useTheme } from '../../../src/web/theme/theme-provider.tsx'
import { stubMatchMedia } from './helpers.tsx'

function Probe() {
  const { choice, resolved, setChoice } = useTheme()
  return (
    <div>
      <p>
        choice {choice}, resolved {resolved}
      </p>
      <button onClick={() => setChoice('dark')}>dark</button>
      <button onClick={() => setChoice('light')}>light</button>
      <button onClick={() => setChoice('system')}>system</button>
    </div>
  )
}

beforeEach(() => {
  localStorage.clear()
  document.documentElement.className = ''
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('theme helpers', () => {
  it('follows the device when nothing, or something unknown, is remembered', () => {
    expect(readChoice()).toBe('system')
    localStorage.setItem(THEME_KEY, 'purple')
    expect(readChoice()).toBe('system')
  })

  it('reads back what was stored', () => {
    storeChoice('dark')
    expect(localStorage.getItem(THEME_KEY)).toBe('dark')
    expect(readChoice()).toBe('dark')
  })

  it('survives storage that refuses to work', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    expect(readChoice(broken)).toBe('system')
    expect(() => storeChoice('dark', broken)).not.toThrow()
  })

  it('resolves system by the device and a fixed choice by itself', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
  })

  it('puts the class and colour scheme on the root element', () => {
    applyTheme('dark')
    expect(document.documentElement).toHaveClass('dark')
    expect(document.documentElement.style.colorScheme).toBe('dark')
    applyTheme('light')
    expect(document.documentElement).not.toHaveClass('dark')
  })
})

describe('ThemeProvider', () => {
  it('follows a dark device at first and changes with the device', () => {
    const media = stubMatchMedia({ dark: true })
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )
    expect(screen.getByText('choice system, resolved dark')).toBeInTheDocument()
    expect(document.documentElement).toHaveClass('dark')

    act(() => media.setDark(false))
    expect(screen.getByText('choice system, resolved light')).toBeInTheDocument()
    expect(document.documentElement).not.toHaveClass('dark')
  })

  it('remembers a choice, applies it, and ignores the device afterwards', async () => {
    const media = stubMatchMedia({ dark: false })
    const user = userEvent.setup()
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )

    await user.click(screen.getByRole('button', { name: 'dark' }))
    expect(document.documentElement).toHaveClass('dark')
    expect(localStorage.getItem(THEME_KEY)).toBe('dark')

    act(() => media.setDark(false))
    expect(document.documentElement).toHaveClass('dark')

    await user.click(screen.getByRole('button', { name: 'system' }))
    expect(document.documentElement).not.toHaveClass('dark')
  })

  it('starts from the remembered choice on the next visit', () => {
    stubMatchMedia({ dark: false })
    localStorage.setItem(THEME_KEY, 'dark')
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )
    expect(screen.getByText('choice dark, resolved dark')).toBeInTheDocument()
  })
})
