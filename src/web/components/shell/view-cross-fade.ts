import type { createBrowserRouter, To } from 'react-router'

type AppRouter = ReturnType<typeof createBrowserRouter>

const pathOf = (to: To | number | null): string | undefined => {
  if (typeof to === 'string') return to.split(/[?#]/)[0]
  return typeof to === 'object' ? to?.pathname : undefined
}

const canCrossFade = () =>
  typeof document.startViewTransition === 'function' &&
  !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/**
 * Makes every move to another view cross-fade, whoever asks for it, by wrapping the router's own
 * `navigate`. A change of query or state on the view already shown, and a step through history,
 * go straight through. Returns the undo.
 */
export function crossFadeViews(router: AppRouter): () => void {
  const navigate = router.navigate
  router.navigate = ((to: To | null, options?: Parameters<AppRouter['navigate']>[1]) => {
    const path = pathOf(to)
    if (!path || path === router.state.location.pathname || !canCrossFade()) {
      return navigate(to, options)
    }
    // Flushed, so the browser's picture of the new view has the new view in it.
    const transition = document.startViewTransition(() =>
      navigate(to, { ...options, flushSync: true }),
    )
    // A later move skips this fade, which rejects these two; the view still changes.
    transition.ready.catch(() => {})
    transition.finished.catch(() => {})
    // Callers that wait for the move get the new view on the page, not one still to come.
    return transition.updateCallbackDone
  }) as AppRouter['navigate']
  return () => {
    router.navigate = navigate
  }
}
