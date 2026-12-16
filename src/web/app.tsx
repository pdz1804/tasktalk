import { QueryClientProvider } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useEffect } from 'react'
import type { createBrowserRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { crossFadeViews } from './components/shell/view-cross-fade.ts'
import { loadPart, setUnauthenticatedHandler } from './lib/api.ts'
import { queryClient as appQueryClient } from './lib/query.ts'
import { RegistryContext, registry as installed } from './registry.ts'
import type { Registry } from './registry.ts'
import { createSessionLostHandler, PartBoundary } from './router.tsx'
import { ThemeProvider } from './theme/theme-provider.tsx'

// A message shown before this arrives waits in the toast store.
const Toaster = lazy(() =>
  loadPart(import('./components/ui/toast.tsx')).then((m) => ({ default: m.Toaster })),
)

type AppRouter = ReturnType<typeof createBrowserRouter>

interface AppProps {
  /** The features to show; the installed ones unless a test passes its own. */
  registry?: Registry
  queryClient?: QueryClient
  /** Made once, outside React, so a second render never starts a second history listener. */
  router: AppRouter
}

export function App({ registry = installed, queryClient = appQueryClient, router }: AppProps) {
  useEffect(() => crossFadeViews(router), [router])

  useEffect(() => {
    setUnauthenticatedHandler(createSessionLostHandler(router, registry, queryClient))
    return () => setUnauthenticatedHandler(() => {})
  }, [router, registry, queryClient])

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <RegistryContext value={registry}>
          <RouterProvider router={router} />
          <PartBoundary className="fixed inset-x-0 top-0 z-[70] border-b border-control bg-raised shadow-paper">
            <Suspense fallback={null}>
              <Toaster />
            </Suspense>
          </PartBoundary>
        </RegistryContext>
      </ThemeProvider>
    </QueryClientProvider>
  )
}
