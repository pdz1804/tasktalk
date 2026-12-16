import { createHash } from 'node:crypto'
import { Hono } from 'hono'
import { createAuth, type Auth, type AuthEnv } from '../../../src/server/auth/index.ts'
import { loadConfig, type Config } from '../../../src/server/config.ts'
import { projects, sessions, users } from '../../../src/server/db/schema.ts'
import { createErrorHandler } from '../../../src/server/lib/errors.ts'
import type { Database } from '../../../src/server/types.ts'
import { createTestDatabase } from '../../helpers/db.ts'

export const SIGNING_KEY = 'k'.repeat(40)
export const PASSWORD = 'correct horse battery'
export const COOKIE_NAME = 'tasktalk_session'
export const HOUR = 3_600_000
export const DAY = 24 * HOUR

export interface SendOptions {
  method?: string
  body?: unknown
  /** The raw request body and its content type, for a form or broken JSON. */
  raw?: { body: string; contentType: string }
  cookie?: string
  /** `null` sends no Origin header. */
  origin?: string | null
  host?: string
  address?: string
}

export interface HarnessOptions {
  nodeEnv?: 'test' | 'production'
  appOrigins?: string
  database?: Database
}

/** The auth sub-app mounted on a bare Hono app, with an in-memory database and a clock the test moves. */
export function createHarness(options: HarnessOptions = {}) {
  const database = options.database ?? createTestDatabase()
  const clock = { time: Date.parse('2026-12-16T10:00:00.000Z') }
  const env: Record<string, string> = {
    NODE_ENV: options.nodeEnv ?? 'test',
    SESSION_SECRET: SIGNING_KEY,
  }
  if (options.appOrigins) env.APP_ORIGINS = options.appOrigins
  const config: Config = loadConfig(env, { warn: () => {} })

  function mount(auth: Auth) {
    return new Hono<AuthEnv>()
      .onError(createErrorHandler(() => {}))
      .route('/api', auth.routes)
      .get('/api/protected', auth.requireUser, (c) => c.json({ userId: c.get('userId') }))
      .on(['PUT', 'PATCH', 'DELETE'], '/api/changes', auth.originGuard, (c) => c.json({ ok: true }))
  }

  const auth = createAuth(database, config, { now: () => clock.time })
  const app = mount(auth)

  async function send(path: string, opts: SendOptions = {}): Promise<Response> {
    return sendTo(app, path, opts)
  }

  return { database, config, clock, auth, app, send, mount, sendTo }
}

export function sendTo(
  app: Hono<AuthEnv>,
  path: string,
  opts: SendOptions = {},
): Promise<Response> {
  const host = opts.host ?? 'localhost:4310'
  const headers: Record<string, string> = { Host: host }
  const origin = opts.origin === undefined ? `http://${host}` : opts.origin
  if (origin !== null) headers.Origin = origin
  if (opts.cookie) headers.Cookie = opts.cookie
  let body: string | undefined
  if (opts.raw) {
    body = opts.raw.body
    headers['Content-Type'] = opts.raw.contentType
  } else if (opts.body !== undefined) {
    body = JSON.stringify(opts.body)
    headers['Content-Type'] = 'application/json'
  }
  const method = opts.method ?? (path === '/me' || path === '/protected' ? 'GET' : 'POST')
  return Promise.resolve(
    app.request(
      `http://${host}/api${path}`,
      { method, headers, body },
      { incoming: { socket: { remoteAddress: opts.address ?? '10.0.0.1' } } },
    ),
  )
}

/** `name=value` of the session cookie set by a response, ready to send back; undefined when none. */
export function sessionCookie(res: Response): string | undefined {
  const line = res.headers.getSetCookie().find((item) => item.startsWith(`${COOKIE_NAME}=`))
  return line?.split(';')[0]
}

/** The whole `Set-Cookie` line of the session cookie. */
export function sessionSetCookie(res: Response): string | undefined {
  return res.headers.getSetCookie().find((item) => item.startsWith(`${COOKIE_NAME}=`))
}

/** The token inside a signed cookie pair (`name=token.signature`, URL-encoded). */
export function tokenOf(cookie: string): string {
  const value = decodeURIComponent(cookie.slice(COOKIE_NAME.length + 1))
  return value.slice(0, value.lastIndexOf('.'))
}

export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

export function counts(database: Database) {
  return {
    users: database.select().from(users).all().length,
    projects: database.select().from(projects).all().length,
    sessions: database.select().from(sessions).all().length,
  }
}

export async function signUp(
  h: ReturnType<typeof createHarness>,
  email: string,
  password = PASSWORD,
  opts: SendOptions = {},
) {
  const res = await h.send('/auth/sign-up', { body: { email, password }, ...opts })
  return { res, cookie: sessionCookie(res) }
}
