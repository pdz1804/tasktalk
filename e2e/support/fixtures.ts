import { randomUUID } from 'node:crypto'
import { test as base, expect } from '@playwright/test'
import type { APIRequestContext, BrowserContext, Page } from '@playwright/test'
import { hashPassword } from '../../src/server/auth/password.ts'
import { closeDatabase, openDatabase } from '../../src/server/db/connection.ts'
import { users } from '../../src/server/db/schema.ts'
import { createInbox } from '../../src/server/services/projects.ts'
import { localDate } from '../../src/shared/dates.ts'
import type { CreateTaskInput, Task } from '../../src/shared/tasks.ts'
import { MODEL_SERVER } from './servers.ts'

export { expect }

export const PASSWORD = 'made-up-pass-1234'

export const newEmail = () => `e2e-${randomUUID()}@example.com`

export const today = () => localDate()

/**
 * Writes a new account straight into a server's database. The app allows only 10 sign-ups from one
 * address in 15 minutes, so only the journeys about signing up use the form.
 */
export async function createAccount(server = MODEL_SERVER): Promise<string> {
  const email = newEmail()
  const passwordHash = await hashPassword(PASSWORD)
  const database = openDatabase(server.database)
  try {
    database.transaction((tx) => {
      const row = tx.insert(users).values({ email, passwordHash }).returning({ id: users.id }).get()
      createInbox(tx, row.id)
    })
  } finally {
    closeDatabase(database)
  }
  return email
}

/** The REST API as the signed-in person of a context, for setting up and reading back. */
export class Api {
  constructor(
    private readonly request: APIRequestContext,
    readonly origin: string,
  ) {}

  /** A change is refused without an `Origin` header, which this client does not send by itself. */
  private headers() {
    return { Origin: this.origin }
  }

  async signIn(email: string, password = PASSWORD): Promise<void> {
    const response = await this.request.post(`${this.origin}/api/auth/sign-in`, {
      headers: this.headers(),
      data: { email, password },
    })
    expect(response.status()).toBe(200)
  }

  async post<T>(path: string, data: unknown): Promise<T> {
    const response = await this.request.post(`${this.origin}/api${path}`, {
      headers: this.headers(),
      data,
    })
    expect(response.ok(), `POST ${path} answered ${response.status()}`).toBe(true)
    return (await response.json()) as T
  }

  get(path: string) {
    return this.request.get(`${this.origin}/api${path}`)
  }

  addProject(name: string) {
    return this.post<{ id: string }>('/projects', { name })
  }

  addTask(task: CreateTaskInput) {
    return this.post<Task>('/tasks', task)
  }

  async listTasks(query: Record<string, string> = { view: 'inbox' }): Promise<Task[]> {
    const response = await this.get(`/tasks?${new URLSearchParams({ today: today(), ...query })}`)
    expect(response.status()).toBe(200)
    return (await response.json()) as Task[]
  }
}

/** Signs a new account in on a context; its pages share the session cookie. */
export async function signInNewAccount(context: BrowserContext, server = MODEL_SERVER) {
  const email = await createAccount(server)
  const api = new Api(context.request, server.url)
  await api.signIn(email)
  return { email, api }
}

/**
 * Collects script errors of a page. A refused request is also printed as a console error by the
 * browser; those are answers the app handles, and each journey checks what the person sees.
 */
export function watchForErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() !== 'error') return
    if (!message.text().startsWith('Failed to load resource')) errors.push(message.text())
  })
  return errors
}

interface Fixtures {
  account: { email: string; api: Api }
  noScriptErrors: void
}

export const test = base.extend<Fixtures>({
  noScriptErrors: [
    async ({ page }, use) => {
      const errors = watchForErrors(page)
      await use()
      expect(errors, 'errors in the browser console').toEqual([])
    },
    { auto: true },
  ],
  account: async ({ context }, use) => {
    await use(await signInNewAccount(context))
  },
})
