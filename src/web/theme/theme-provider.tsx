import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useMediaQuery } from '../lib/use-media-query.ts'
import { applyTheme, readChoice, resolveTheme, storeChoice } from './theme.ts'
import type { ResolvedTheme, ThemeChoice } from './theme.ts'

interface ThemeValue {
  choice: ThemeChoice
  resolved: ResolvedTheme
  setChoice: (choice: ThemeChoice) => void
}

const ThemeContext = createContext<ThemeValue | null>(null)

/** Follows the device until a choice is made, then keeps that choice. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [choice, setChoiceState] = useState<ThemeChoice>(() => readChoice())
  const deviceIsDark = useMediaQuery('(prefers-color-scheme: dark)')
  const resolved = resolveTheme(choice, deviceIsDark)

  useLayoutEffect(() => applyTheme(resolved), [resolved])

  const setChoice = useCallback((next: ThemeChoice) => {
    storeChoice(next)
    setChoiceState(next)
  }, [])

  const value = useMemo(() => ({ choice, resolved, setChoice }), [choice, resolved, setChoice])
  return <ThemeContext value={value}>{children}</ThemeContext>
}

export function useTheme(): ThemeValue {
  const value = useContext(ThemeContext)
  if (!value) throw new Error('useTheme needs a ThemeProvider above it')
  return value
}
