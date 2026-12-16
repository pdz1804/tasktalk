import { QueryClientProvider } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import type { createBrowserRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { Toaster } from './components/ui/toast.tsx'
import { setUnauthenticatedHandler } from './lib/api.ts'
import { queryClient as appQueryClient } from './lib/query.ts'
import { RegistryContext, registry as installed } from './registry.ts'
import type { Registry } from './registry.ts'
import { createSessionLostHandler } from './router.tsx'
import { ThemeProvider } from './theme/theme-provider.tsx'

type AppRouter = ReturnType<typeof createBrowserRouter>

interface AppProps {
  /** The features to show; the installed ones unless a test passes its own. */
  registry?: Registry
  queryClient?: QueryClient
  /** Made once, outside React, so a second render never starts a second history listener. */
  router: AppRouter
}

export function App({ registry = installed, queryClient = appQueryClient, router }: AppProps) {
  useEffect(() => {
    setUnauthenticatedHandler(createSessionLostHandler(router, registry, queryClient))
    return () => setUnauthenticatedHandler(() => {})
  }, [router, registry, queryClient])

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <RegistryContext value={registry}>
          <RouterProvider router={router} />
          <Toaster />
        </RegistryContext>
      </ThemeProvider>
    </QueryClientProvider>
  )
}
