import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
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

const css = readFileSync(resolve('src/web/styles/index.css'), 'utf8')

/** The custom properties declared in the first block that opens with `selector`. */
function tokens(selector: ':root' | '.dark'): Map<string, string> {
  const body = css.split(`\n${selector} {`)[1]?.split('\n}')[0] ?? ''
  return new Map(
    [...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((match) => [match[1]!, match[2]!.trim()]),
  )
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

function contrast(a: string, b: string): number {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (light! + 0.05) / (dark! + 0.05)
}

const surfaces = ['canvas', 'panel', 'raised', 'hover']
const onSurfaces = (names: string[]) =>
  names.flatMap((name) => surfaces.map((surface) => [name, surface] as const))

const textPairs = [
  ...onSurfaces(['fg', 'fg-muted', 'accent', 'danger']),
  ['accent-fg', 'accent'],
  ['accent-fg', 'accent-hover'],
  ['danger-fg', 'danger'],
  ['bubble-me-fg', 'bubble-me'],
  ['fg', 'accent-soft'],
  ['fg-muted', 'accent-soft'],
  ['accent', 'accent-soft'],
  ['danger', 'accent-soft'],
  ['fg', 'danger-soft'],
  ['danger', 'danger-soft'],
] as const

// Control borders, the focus ring and the priority dots. A highlighted row is accent-soft.
const marks = ['control', 'priority-urgent', 'priority-high', 'priority-medium']
const controlPairs = [
  ...onSurfaces([...marks, 'accent']),
  ...marks.map((mark) => [mark, 'accent-soft'] as const),
]

describe.each([':root', '.dark'] as const)('contrast of the %s tokens', (selector) => {
  const values = tokens(selector)
  const ratio = (front: string, back: string) => {
    const [a, b] = [values.get(front), values.get(back)]
    expect(a, front).toMatch(/^#[0-9a-f]{6}$/)
    expect(b, back).toMatch(/^#[0-9a-f]{6}$/)
    return contrast(a!, b!)
  }

  it.each(textPairs)('%s text on %s is at least 4.5 to 1', (front, back) => {
    expect(ratio(front, back)).toBeGreaterThanOrEqual(4.5)
  })

  it.each(controlPairs)('%s marks on %s are at least 3 to 1', (front, back) => {
    expect(ratio(front, back)).toBeGreaterThanOrEqual(3)
  })
})

describe('shape and motion tokens', () => {
  it('names durations and easings', () => {
    const values = tokens(':root')
    for (const name of ['dur-fast', 'dur-med', 'dur-done', 'ease-settle', 'ease-spring']) {
      expect(values.has(name), name).toBe(true)
    }
    expect(parseFloat(values.get('dur-done')!)).toBeLessThanOrEqual(250)
  })

  it('leaves the names Tailwind defines to Tailwind, so its utilities keep their meaning', () => {
    const names = (sheet: string) =>
      new Set([...sheet.matchAll(/^\s*(--[\w-]+):/gm)].map((match) => match[1]!))
    const theirs = names(
      readFileSync(createRequire(import.meta.url).resolve('tailwindcss/theme.css'), 'utf8'),
    )
    expect(theirs).toContain('--radius-lg')
    // The two faces the app sets on purpose.
    const shared = [...names(css)].filter((name) => theirs.has(name))
    expect(shared).toEqual(['--font-sans', '--font-mono'])
  })

  it('cuts every animation and transition to under 1 ms when less motion is asked for', () => {
    const reduced = css.split('@media (prefers-reduced-motion: reduce)')[1] ?? ''
    // The rule has to reach every element, not just name the durations.
    expect(reduced).toMatch(/^\s*\{\s*\*,\s*\*::before,\s*\*::after[,\s]/)
    for (const property of ['animation-duration', 'transition-duration']) {
      const value = new RegExp(`${property}: ([\\d.]+)ms !important`).exec(reduced)?.[1]
      expect(Number(value), property).toBeLessThan(1)
    }
    for (const declaration of [
      'animation-iteration-count: 1',
      'animation-delay: 0s',
      'transition-delay: 0s',
    ]) {
      expect(reduced).toContain(`${declaration} !important`)
    }
  })
})

// The fonts are only self-hosted while their style sheets point at files of their own package,
// which the build copies next to the app.
describe('fonts', () => {
  const require = createRequire(import.meta.url)
  const sheets = [...css.matchAll(/@import '(@fontsource[^']+)';/g)].map((match) => match[1]!)

  it('loads the display serif, upright and italic', () => {
    expect(sheets).toContain('@fontsource-variable/newsreader')
    expect(sheets).toContain('@fontsource-variable/newsreader/wght-italic.css')
    expect(css).toContain("--font-display: 'Newsreader Variable'")
  })

  it.each(sheets)('%s is served from files the app ships', (sheet) => {
    const path = require.resolve(sheet)
    const urls = [...readFileSync(path, 'utf8').matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]!)
    expect(urls.length).toBeGreaterThan(0)
    for (const url of urls) {
      expect(url).toMatch(/^\.\/files\//)
      expect(existsSync(resolve(dirname(path), url)), url).toBe(true)
    }
  })

  it('names no other host', () => {
    expect(css).not.toMatch(/https?:|url\(\s*['"]?\/\//)
  })
})
