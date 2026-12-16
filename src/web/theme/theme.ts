export type ThemeChoice = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'

/** The only thing the browser keeps for the web app; index.html reads the same key before paint. */
export const THEME_KEY = 'tasktalk-theme'

export const themeChoices: readonly ThemeChoice[] = ['light', 'dark', 'system']

function isChoice(value: unknown): value is ThemeChoice {
  return value === 'light' || value === 'dark' || value === 'system'
}

function browserStorage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined // storage can be blocked entirely
  }
}

/** The remembered choice, or `system` (follow the device) when nothing valid is remembered. */
export function readChoice(storage: Pick<Storage, 'getItem'> | undefined = browserStorage()) {
  try {
    const stored = storage?.getItem(THEME_KEY)
    return isChoice(stored) ? stored : 'system'
  } catch {
    return 'system'
  }
}

export function storeChoice(
  choice: ThemeChoice,
  storage: Pick<Storage, 'setItem'> | undefined = browserStorage(),
): void {
  try {
    storage?.setItem(THEME_KEY, choice)
  } catch {
    // The choice still applies for this visit; it just is not remembered.
  }
}

export function resolveTheme(choice: ThemeChoice, deviceIsDark: boolean): ResolvedTheme {
  if (choice === 'system') return deviceIsDark ? 'dark' : 'light'
  return choice
}

export function applyTheme(theme: ResolvedTheme, root: HTMLElement = document.documentElement) {
  root.classList.toggle('dark', theme === 'dark')
  root.style.colorScheme = theme
}
