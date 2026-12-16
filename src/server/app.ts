import { Hono } from 'hono'
import type { Config } from './config.ts'
import { createErrorHandler, notFoundHandler } from './lib/errors.ts'

export interface AppOptions {
  /** Settings of this app. The routes that read them arrive with the layers that need them. */
  config?: Config
  /** The database. The routes that use it arrive with the database layer. */
  database?: unknown
  /** Builds the chat model. The routes that use it arrive with the chat layer. */
  getModel?: () => unknown
  /** Where unexpected errors are written; the client never sees them. */
  log?: (message: string, error: unknown) => void
}

const logToConsole = (message: string, error: unknown) => console.error(message, error)

/**
 * Builds the whole API under `/api`. Everything it needs comes in as an option, so a test can make
 * its own app with an in-memory database and a scripted model.
 */
export function createApp(options: AppOptions = {}) {
  return new Hono()
    .basePath('/api')
    .onError(createErrorHandler(options.log ?? logToConsole))
    .notFound(notFoundHandler)
    .get('/health', (c) => c.json({ ok: true as const }))
}

/** The type the browser's typed client is built from. */
export type AppType = ReturnType<typeof createApp>

/** An app with no database or model, for the type and for tools that only need the routes. */
export const app = createApp()
