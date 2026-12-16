import type { QueryClient } from '@tanstack/react-query'
import { Component, lazy, Suspense } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { Link, matchPath, Navigate, Outlet, useLocation } from 'react-router'
import type { RouteObject } from 'react-router'
import { EmptyState, ErrorState } from './components/empty-state.tsx'
import { Button } from './components/ui/button.tsx'
import { Skeleton } from './components/ui/skeleton.tsx'
import { ApiError, ChunkError, loadPart } from './lib/api.ts'
import { useMe } from './lib/use-me.ts'
import type { Registry } from './registry.ts'

export const SIGN_IN_PATH = '/sign-in'

const AppShell = lazy(() =>
  loadPart(import('./components/shell/app-shell.tsx')).then((m) => ({ default: m.AppShell })),
)

/**
 * Shows the could-not-reach message where a lazily loaded part failed to arrive. Any other error is
 * passed on.
 */
export class PartBoundary extends Component<
  { children: ReactNode; className?: string },
  { error: unknown }
> {
  override state: { error: unknown } = { error: null }

  static getDerivedStateFromError(error: unknown) {
    return { error }
  }

  override render() {
    const { error } = this.state
    if (!error) return this.props.children
    if (!(error instanceof ChunkError)) throw error
    return (
      <div className={this.props.className}>
        <ErrorState description={error.message} onRetry={() => window.location.reload()} />
      </div>
    )
  }
}

export function LoadingPage() {
  return (
    <div role="status" aria-label="Loading" className="flex h-dvh flex-col gap-3 p-6">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-4 w-full max-w-md" />
      <Skeleton className="h-4 w-full max-w-sm" />
    </div>
  )
}

/** Keeps a page from rendering until `GET /me` says who is looking at it. */
function RequireSession() {
  const me = useMe()
  const { pathname } = useLocation()

  if (me.isPending) return <LoadingPage />
  if (me.error instanceof ApiError && me.error.status === 401) {
    // Without a sign-in screen to land on, redirecting would loop; say so instead.
    if (pathname === SIGN_IN_PATH) {
      return (
        <EmptyState
          heading="h1"
          title="Sign-in is not available"
          description="This build has no sign-in screen installed."
        />
      )
    }
    return <Navigate to={SIGN_IN_PATH} replace />
  }
  if (me.error) {
    return (
      <ErrorState
        title="Could not load your account"
        description={me.error.message}
        onRetry={() => {
          if (me.error instanceof ChunkError) window.location.reload()
          else void me.refetch()
        }}
      />
    )
  }
  return <Outlet />
}

/** A public screen for people who are not signed in: a signed-in person is sent to `/`. */
function GuestOnly({ children }: { children: ReactElement }) {
  const me = useMe()
  if (me.isPending) return <LoadingPage />
  return me.data ? <Navigate to="/" replace /> : children
}

function Fallback({ installed }: { installed: boolean }) {
  if (!installed) {
    return (
      <EmptyState
        heading="h1"
        title="Nothing here yet"
        description="No screens are installed in this build. Features appear here as they are added."
      />
    )
  }
  return (
    <EmptyState
      heading="h1"
      title="Page not found"
      description="That address does not lead anywhere."
      action={
        <Button asChild variant="secondary">
          <Link to="/">Go to the start</Link>
        </Button>
      }
    />
  )
}

/** Public routes stand alone; every other route needs a session and sits inside the shell. */
export function buildRoutes(registry: Registry): RouteObject[] {
  const publicRoutes = registry.routes.filter((route) => route.public)
  const signedInRoutes = registry.routes.filter((route) => !route.public)
  return [
    ...publicRoutes.map(({ path, element, guest }) => ({
      path,
      element: guest ? <GuestOnly>{element}</GuestOnly> : element,
    })),
    {
      element: <RequireSession />,
      children: [
        {
          element: (
            <PartBoundary>
              <Suspense fallback={<LoadingPage />}>
                <AppShell />
              </Suspense>
            </PartBoundary>
          ),
          children: [
            ...signedInRoutes.map(({ path, element }) => ({ path, element })),
            { path: '*', element: <Fallback installed={signedInRoutes.length > 0} /> },
          ],
        },
      ],
    },
  ]
}

interface Navigator {
  state: { location: { pathname: string } }
  navigate: (to: string, options?: { replace?: boolean }) => unknown
}

/**
 * What runs when any call learns the session is gone: forget the previous person's data and go to
 * sign-in, unless the person is already on a screen that needs no session.
 */
export function createSessionLostHandler(
  router: Navigator,
  registry: Registry,
  queryClient: QueryClient,
): () => void {
  return () => {
    const { pathname } = router.state.location
    const onPublicScreen =
      pathname === SIGN_IN_PATH ||
      registry.routes.some((route) => route.public && matchPath(route.path, pathname))
    if (onPublicScreen) return
    queryClient.clear()
    void router.navigate(SIGN_IN_PATH, { replace: true })
  }
}
