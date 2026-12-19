import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MAX_BODY_BYTES } from '../../../src/server/routes/input.ts'
import { closeDatabase, snapshot } from '../../helpers/db.ts'
import { TODAY, call, expectError, setup, signUp } from './helpers.ts'

/** The route table of the architecture overview. */
const publicRoutes = [
  'GET /health',
  'POST /auth/sign-up',
  'POST /auth/sign-in',
  'POST /auth/sign-out',
]
const privateRoutes = [
  'GET /me',
  'GET /auth/sessions',
  'DELETE /auth/sessions/:id',
  'POST /auth/password',
  'POST /auth/account/delete',
  'GET /projects',
  'POST /projects',
  'PATCH /projects/:id',
  'DELETE /projects/:id',
  'GET /labels',
  'DELETE /labels/:id',
  'GET /tasks',
  'GET /tasks/counts',
  'POST /tasks',
  'POST /tasks/bulk',
  'GET /tasks/:id',
  'PATCH /tasks/:id',
  'POST /tasks/:id/complete',
  'POST /tasks/:id/reopen',
  'DELETE /tasks/:id',
  'GET /tasks/:taskId/subtasks',
  'POST /tasks/:taskId/subtasks',
  'PATCH /tasks/:taskId/subtasks/:subtaskId',
  'DELETE /tasks/:taskId/subtasks/:subtaskId',
  'GET /export',
  'POST /import',
  'GET /chat/status',
  'POST /chat',
]
const changes = (routes: string[]) => routes.filter((route) => !route.startsWith('GET '))

const split = (route: string) => {
  const [method = '', path = ''] = route.split(' ')
  return { method, path: path.replace(/:[^/]+/g, 'some-id') }
}

let t: ReturnType<typeof setup>

beforeEach(() => {
  t = setup()
})
afterEach(() => {
  expect(t.logged).toEqual([])
  closeDatabase(t.database)
})

describe('route table', () => {
  it('is exactly the one of the overview', () => {
    const served = t.app.routes
      .filter((route) => route.method !== 'ALL')
      .map((route) => `${route.method} ${route.path.replace(/^\/api/, '')}`)
    expect([...new Set(served)].sort()).toEqual([...publicRoutes, ...privateRoutes].sort())
  })

  it('answers health without a session', async () => {
    const response = await call(t.app, 'GET', '/health', { origin: null })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
  })

  it.each(privateRoutes)('%s needs a session', async (route) => {
    const { method, path } = split(route)
    await expectError(await call(t.app, method, path), 401, 'UNAUTHENTICATED')
  })

  it.each(['/nothing', '/tasks-old', '/projects/a/b/c'])(
    'answers %s with 404 to a signed-in person',
    async (path) => {
      const person = await signUp(t.app, 'ann@example.com')
      await expectError(await person.send('GET', path), 404, 'NOT_FOUND')
    },
  )
})

describe('origin', () => {
  it.each(changes([...publicRoutes, ...privateRoutes]))(
    '%s refuses a foreign or missing Origin and changes nothing',
    async (route) => {
      const person = await signUp(t.app, 'ann@example.com')
      const task = await person.createTask({ title: 'Keep me', labels: ['home'] })
      const before = snapshot(t.database)
      const { method, path } = split(route)
      const url = path.startsWith('/tasks/') ? path.replace('some-id', task.id) : path
      for (const origin of ['https://other.example', null]) {
        const response = await person.send(method, url, { origin, body: { name: 'x' } })
        await expectError(response, 403, 'FORBIDDEN_ORIGIN')
      }
      expect(snapshot(t.database)).toEqual(before)
    },
  )

  it('accepts an origin listed in APP_ORIGINS', async () => {
    const other = setup({ APP_ORIGINS: 'https://tasks.example.org' })
    const person = await signUp(other.app, 'ann@example.com')
    const response = await person.send('POST', '/projects', {
      origin: 'https://tasks.example.org',
      body: { name: 'Home' },
    })
    expect(response.status).toBe(201)
    closeDatabase(other.database)
  })

  it.each(['development', 'test', 'production'])(
    'under NODE_ENV=%s does not trust another port of this computer',
    async (nodeEnv) => {
      const other = setup({ NODE_ENV: nodeEnv })
      const response = await call(other.app, 'POST', '/auth/sign-up', {
        origin: 'http://localhost:4311',
        body: { email: 'ann@example.com', password: 'correct horse battery' },
      })
      await expectError(response, 403, 'FORBIDDEN_ORIGIN')
      closeDatabase(other.database)
    },
  )
})

describe('request bodies', () => {
  it.each([
    ['POST', '/projects'],
    ['POST', '/tasks'],
    ['POST', '/tasks/bulk'],
    ['POST', '/tasks/some-id/subtasks'],
    ['PATCH', '/tasks/some-id'],
  ])('%s %s refuses a body over the limit and one that is not JSON', async (method, path) => {
    const person = await signUp(t.app, 'ann@example.com')
    const before = snapshot(t.database)
    const huge = JSON.stringify({ name: 'a', title: 'a'.repeat(MAX_BODY_BYTES) })
    await expectError(await person.send(method, path, { raw: huge }), 413, 'PAYLOAD_TOO_LARGE')
    await expectError(await person.send(method, path, { raw: '{"name":' }), 400, 'VALIDATION_ERROR')
    expect(snapshot(t.database)).toEqual(before)
  })
})

describe('content type', () => {
  const routes: [string, string][] = [
    ['POST', '/auth/sign-up'],
    ['POST', '/auth/sign-in'],
    ['POST', '/projects'],
    ['POST', '/tasks'],
    ['POST', '/tasks/bulk'],
    ['POST', '/tasks/some-id/subtasks'],
    ['PATCH', '/tasks/some-id'],
    ['POST', '/import'],
    ['POST', '/chat'],
  ]

  it.each([
    'text/plain;charset=UTF-8',
    'application/x-www-form-urlencoded',
    'multipart/form-data; boundary=x',
    null,
  ])('refuses a body sent as %s on every route that reads one', async (type) => {
    const person = await signUp(t.app, 'ann@example.com')
    const before = snapshot(t.database)
    const raw = JSON.stringify({
      name: 'Home',
      title: 'Home',
      email: 'bob@example.com',
      password: 'correct horse battery',
    })
    for (const [method, path] of routes) {
      const response = await person.send(method, path, { raw, type })
      const error = await expectError(response, 400, 'VALIDATION_ERROR')
      expect(error.message).toContain('JSON')
    }
    expect(snapshot(t.database)).toEqual(before)
  })

  it('accepts the JSON type with a charset, and a change without a body or a type', async () => {
    const person = await signUp(t.app, 'ann@example.com')
    const created = await person.send('POST', '/tasks', {
      body: { title: 'Sweep' },
      type: 'Application/JSON; charset=utf-8',
    })
    expect(created.status).toBe(201)
    const { id } = (await created.json()) as { id: string }
    const done = await person.send('POST', `/tasks/${id}/complete`, { raw: '', type: null })
    expect(done.status).toBe(200)
    expect((await person.send('POST', '/auth/sign-out')).status).toBe(204)
  })
})

describe('unknown errors', () => {
  it('answers 500 INTERNAL with no detail and logs the cause', async () => {
    const broken = setup()
    const person = await signUp(broken.app, 'ann@example.com')
    closeDatabase(broken.database)
    // expected, a test causes this on purpose: the database is closed under the app
    const response = await person.send('GET', `/tasks?today=${TODAY}`)
    const error = await expectError(response, 500, 'INTERNAL')
    expect(error.message).not.toMatch(/database|connection/i)
    expect(broken.logged).toHaveLength(1)
  })
})
