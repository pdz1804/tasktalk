import { createContext, useContext } from 'react'
import type { ComponentType, ReactElement } from 'react'

export interface FeatureRoute {
  path: string
  element: ReactElement
  /** A public route (sign-in, sign-up) is shown without a session and without the app shell. */
  public?: boolean
  /**
   * For a public route that makes no sense once signed in (sign-in, sign-up): a signed-in person is
   * sent to `/`. After a successful sign-in, call `invalidateMe()` from `lib/query.ts` and navigate.
   */
  guest?: boolean
}

/**
 * What `src/web/features/<name>/index.ts` may export. Everything is optional: a feature plugs in
 * only the slots it needs, so features are built without editing the router or the shell.
 */
export interface Feature {
  routes?: FeatureRoute[]
  /** Navigation in the sidebar, above the account menu. */
  sidebar?: ComponentType | ComponentType[]
  /** Dialogs and other layers mounted once for the whole app. */
  overlays?: ComponentType | ComponentType[]
  /** The chat pane; at most one feature may provide it. */
  chatPanel?: ComponentType
}

export interface Registry {
  routes: FeatureRoute[]
  sidebar: ComponentType[]
  overlays: ComponentType[]
  chatPanel: ComponentType | undefined
}

const asList = <T>(value: T | T[] | undefined): T[] =>
  value === undefined ? [] : Array.isArray(value) ? value : [value]

/** Merges feature modules, in the order of their folder names so the result never depends on load order. */
export function buildRegistry(modules: Record<string, Feature>): Registry {
  const registry: Registry = { routes: [], sidebar: [], overlays: [], chatPanel: undefined }
  const pathOwner = new Map<string, string>()
  let chatOwner = ''

  for (const file of Object.keys(modules).sort()) {
    const feature = modules[file] as Feature
    for (const route of feature.routes ?? []) {
      const owner = pathOwner.get(route.path)
      if (owner !== undefined) {
        throw new Error(`Route "${route.path}" is registered by both ${owner} and ${file}.`)
      }
      pathOwner.set(route.path, file)
      registry.routes.push(route)
    }
    registry.sidebar.push(...asList(feature.sidebar))
    registry.overlays.push(...asList(feature.overlays))
    if (feature.chatPanel) {
      if (registry.chatPanel) {
        throw new Error(`The chat panel is provided by both ${chatOwner} and ${file}.`)
      }
      registry.chatPanel = feature.chatPanel
      chatOwner = file
    }
  }
  return registry
}

/** Every feature of `src/web/features`. With none installed this is an empty registry. */
export const registry: Registry = buildRegistry(
  import.meta.glob<Feature>('./features/*/index.ts', { eager: true }),
)

export const RegistryContext = createContext<Registry>(registry)

export function useRegistry(): Registry {
  return useContext(RegistryContext)
}
