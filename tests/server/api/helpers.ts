import { expect } from 'vitest'
import { createApp } from '../../../src/server/app.ts'
import { loadConfig, type Config } from '../../../src/server/config.ts'
import type { Database } from '../../../src/server/types.ts'
import { errorBodySchema, type ErrorCode } from '../../../src/shared/errors.ts'
import type { Project } from '../../../src/shared/projects.ts'
import type { Task } from '../../../src/shared/tasks.ts'
import { createTestDatabase } from '../../helpers/db.ts'

export const TODAY = '2026-12-16'
export const HOST = 'localhost:4310'
export const ORIGIN = `http://${HOST}`
const PASSPHRASE = 'correct horse battery'

export function testConfig(env: Record<string, string> = {}): Config {
  return loadConfig(
    { NODE_ENV: 'test', SESSION_SECRET: 's'.repeat(40), ...env },
    { warn: () => {} },
  )
}

export interface Call {
  body?: unknown
  /** A request body sent as it is, for broken or oversized input. */
  raw?: string
  cookie?: string | undefined
  /** `null` sends no Origin header. */
  origin?: string | null
  /** Replaces the JSON type of a body; `null` sends none. */
  type?: string | null
}

type App = ReturnType<typeof createApp>

export function call(app: App, method: string, path: string, options: Call = {}) {
  const { body, raw, cookie, origin = ORIGIN, type = 'application/json' } = options
  const headers: Record<string, string> = { Host: HOST }
  if (origin !== null) headers.Origin = origin
  if (cookie) headers.Cookie = cookie
  const payload = raw ?? (body === undefined ? undefined : JSON.stringify(body))
  if (payload !== undefined && type !== null) headers['Content-Type'] = type
  // Bytes, not text: a text body without a type would be given `text/plain` by the request itself.
  const bytes = payload === undefined ? undefined : new TextEncoder().encode(payload)
  return Promise.resolve(app.request(`${ORIGIN}/api${path}`, { method, headers, body: bytes }))
}

/** A whole app on a fresh in-memory database, with what it logged. */
export function setup(env: Record<string, string> = {}) {
  const database: Database = createTestDatabase()
  const logged: unknown[] = []
  const app = createApp({
    config: testConfig(env),
    database,
    log: (_message, error) => logged.push(error),
  })
  return { app, database, logged }
}

export const cookieOf = (response: Response): string =>
  response.headers.getSetCookie()[0]?.split(';')[0] ?? ''

/** Signs a new person up and returns a caller that carries their session. */
export async function signUp(app: App, email: string) {
  const response = await call(app, 'POST', '/auth/sign-up', {
    body: { email, password: PASSPHRASE },
  })
  expect(response.status).toBe(201)
  const cookie = cookieOf(response)
  const send = (method: string, path: string, options: Call = {}) =>
    call(app, method, path, { cookie, ...options })

  return {
    cookie,
    send,
    async projects(): Promise<Project[]> {
      return (await send('GET', '/projects')).json() as Promise<Project[]>
    },
    async createProject(name: string): Promise<Project> {
      const created = await send('POST', '/projects', { body: { name } })
      expect(created.status).toBe(201)
      return created.json() as Promise<Project>
    },
    async createTask(body: Record<string, unknown>): Promise<Task> {
      const created = await send('POST', '/tasks', { body })
      expect(created.status).toBe(201)
      return created.json() as Promise<Task>
    },
    async titles(query = ''): Promise<string[]> {
      const listed = await send('GET', `/tasks?today=${TODAY}${query}`)
      expect(listed.status).toBe(200)
      return ((await listed.json()) as Task[]).map((task) => task.title)
    },
  }
}

export async function expectError(response: Response, status: number, code: ErrorCode) {
  expect(response.status).toBe(status)
  const body = errorBodySchema.parse(await response.json())
  expect(body.error.code).toBe(code)
  return body.error
}
