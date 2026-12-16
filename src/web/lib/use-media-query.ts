import { useSyncExternalStore } from 'react'

/** The browser's answer to a media query, kept up to date; false where there is no `matchMedia`. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      if (typeof matchMedia !== 'function') return () => {}
      const list = matchMedia(query)
      list.addEventListener('change', notify)
      return () => list.removeEventListener('change', notify)
    },
    () => typeof matchMedia === 'function' && matchMedia(query).matches,
    () => false,
  )
}

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'

export function usePrefersReducedMotion(): boolean {
  return useMediaQuery(REDUCED_MOTION)
}

/** For code outside React that scrolls: smooth unless the device asked for less motion. */
export function scrollBehavior(): ScrollBehavior {
  const reduced = typeof matchMedia === 'function' && matchMedia(REDUCED_MOTION).matches
  return reduced ? 'auto' : 'smooth'
}
