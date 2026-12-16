import { Hono } from 'hono'
import { createChatRoutes, type GetModel } from './ai/index.ts'
import { createAuth, type AuthEnv } from './auth/index.ts'
import { loadConfig, type Config } from './config.ts'
import { IN_MEMORY, openDatabase } from './db/connection.ts'
import { migrateDatabase } from './db/migrate.ts'
import { createErrorHandler, notFoundHandler } from './lib/errors.ts'
import { restBodyLimit } from './routes/input.ts'
import { createLabelRoutes } from './routes/labels.ts'
import { createProjectRoutes } from './routes/projects.ts'
import { createTaskRoutes } from './routes/tasks.ts'
import type { Database } from './types.ts'

export interface AppOptions {
  /** Defaults to the development settings with no key; the environment is not read here. */
  config?: Config
  /** An open database. Defaults to a private in-memory one. */
  database?: Database
  /** Builds the chat model. Defaults to the factory of the settings. */
  getModel?: GetModel
  /** Where unexpected errors are written; the client never sees them. */
  log?: (message: string, error: unknown) => void
}

/**
 * The Vite dev server. Its proxy rewrites `Host` to the API's address, so without this every change
 * made from the development web app would look like it came from another site.
 */
const DEV_WEB_ORIGINS = ['http://localhost:4311', 'http://127.0.0.1:4311']

const originsFor = ({ nodeEnv, appOrigins }: Config) => ({
  appOrigins: nodeEnv === 'development' ? [...appOrigins, ...DEV_WEB_ORIGINS] : appOrigins,
})

const logToConsole = (message: string, error: unknown) => console.error(message, error)

/**
 * Builds the whole API under `/api` and applies the migrations to its database. Everything it needs
 * comes in as an option, so a test can make its own app with a database and a scripted model.
 */
export function createApp(options: AppOptions = {}) {
  const config = options.config ?? loadConfig({}, { warn: () => {} })
  const database = options.database ?? openDatabase(IN_MEMORY)
  migrateDatabase(database)
  const log = options.log ?? logToConsole
  const auth = createAuth(database, { ...config, ...originsFor(config) })

  return (
    new Hono<AuthEnv>()
      .basePath('/api')
      .onError(createErrorHandler(log))
      .notFound(notFoundHandler)
      .get('/health', (c) => c.json({ ok: true as const }))
      // Every change must come from this site, whichever route it is for.
      .use(auth.originGuard)
      .route('/', auth.routes)
      // Named one by one, so an address that does not exist stays 404 and not 401.
      .use('/projects/*', auth.requireUser, restBodyLimit)
      .use('/labels/*', auth.requireUser, restBodyLimit)
      .use('/tasks/*', auth.requireUser, restBodyLimit)
      .use('/chat/*', auth.requireUser)
      .route('/projects', createProjectRoutes(database))
      .route('/labels', createLabelRoutes(database))
      .route('/tasks', createTaskRoutes(database))
      .route('/', createChatRoutes(database, config, options.getModel, { log }))
  )
}

/** The type the browser's typed client is built from. */
export type AppType = ReturnType<typeof createApp>

/** An app on an empty in-memory database, for tools that only need the routes. */
export const app = createApp()

/**
 * The app on the database file of the settings; the folder is created when it is missing. The
 * caller owns the database and closes it.
 */
export function openApp(config: Config, options: Pick<AppOptions, 'getModel' | 'log'> = {}) {
  const database = openDatabase(config.databasePath)
  return { app: createApp({ ...options, config, database }), database }
}
