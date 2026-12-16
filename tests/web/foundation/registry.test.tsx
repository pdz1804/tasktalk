import { describe, expect, it } from 'vitest'
import { buildRegistry, registry as installed } from '../../../src/web/registry.ts'
import type { Feature } from '../../../src/web/registry.ts'

const Sidebar = () => null
const Second = () => null
const Overlay = () => null
const Chat = () => null

// Typed as `Feature`, so a change to the contract that breaks a feature fails the typecheck here.
const fake: Feature = {
  routes: [
    { path: '/', element: <p>home</p> },
    { path: '/sign-in', element: <p>sign in</p>, public: true },
  ],
  sidebar: Sidebar,
  overlays: [Overlay],
  chatPanel: Chat,
}

describe('feature registry', () => {
  it('is empty when no feature is installed', () => {
    expect(buildRegistry({})).toEqual({
      routes: [],
      sidebar: [],
      overlays: [],
      chatPanel: undefined,
    })
  })

  it('collects the routes, sidebar, overlays and chat panel of a feature', () => {
    const registry = buildRegistry({ './features/fake/index.ts': fake })
    expect(registry.routes.map((route) => [route.path, route.public ?? false])).toEqual([
      ['/', false],
      ['/sign-in', true],
    ])
    expect(registry.sidebar).toEqual([Sidebar])
    expect(registry.overlays).toEqual([Overlay])
    expect(registry.chatPanel).toBe(Chat)
  })

  it('accepts a feature that only fills one slot', () => {
    const registry = buildRegistry({ './features/a/index.ts': { overlays: Overlay } })
    expect(registry.overlays).toEqual([Overlay])
    expect(registry.routes).toEqual([])
  })

  it('orders features by folder name whatever order they were loaded in', () => {
    const registry = buildRegistry({
      './features/tasks/index.ts': { sidebar: Second },
      './features/auth/index.ts': { sidebar: Sidebar },
    })
    expect(registry.sidebar).toEqual([Sidebar, Second])
  })

  it('refuses two features that claim the same path', () => {
    expect(() =>
      buildRegistry({
        './features/a/index.ts': { routes: [{ path: '/x', element: <p>a</p> }] },
        './features/b/index.ts': { routes: [{ path: '/x', element: <p>b</p> }] },
      }),
    ).toThrow(/"\/x" is registered by both .*a.* and .*b/)
  })

  it('refuses two chat panels', () => {
    expect(() =>
      buildRegistry({
        './features/a/index.ts': { chatPanel: Chat },
        './features/b/index.ts': { chatPanel: Chat },
      }),
    ).toThrow(/chat panel is provided by both/)
  })
})

describe('installed features', () => {
  it('are all there at start, with their screens and chat still to be loaded', () => {
    expect(installed.routes.map((route) => route.path)).toContain('/sign-in')
    const slots = [...installed.sidebar, ...installed.overlays, installed.chatPanel]
    expect(installed.sidebar).not.toHaveLength(0)
    expect(installed.overlays).not.toHaveLength(0)
    for (const slot of slots) expect(slot).toHaveProperty('$$typeof', Symbol.for('react.lazy'))
  })
})
