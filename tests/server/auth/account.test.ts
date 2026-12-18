import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import * as passwords from '../../../src/server/auth/password.ts'
import { resetPassword } from '../../../scripts/reset-password.ts'
import { createApp } from '../../../src/server/app.ts'
import { closeDatabase, openDatabase } from '../../../src/server/db/connection.ts'
import { migrateDatabase } from '../../../src/server/db/migrate.ts'
import {
  labels,
  projects,
  sessions,
  taskLabels,
  tasks,
  users,
} from '../../../src/server/db/schema.ts'
import { errorBodySchema } from '../../../src/shared/errors.ts'
import { sessionSchema } from '../../../src/shared/auth.ts'
import {
  createHarness,
  DAY,
  HOUR,
  PASSWORD,
  sendTo,
  sessionCookie,
  sha256,
  signUp,
  tokenOf,
} from './harness.ts'

type Harness = ReturnType<typeof createHarness>
const email = 'ann@example.com'
const passwordChange = { currentPassword: PASSWORD, newPassword: 'new password' }
const accountDelete = { email, currentPassword: PASSWORD }

const errorCode = async (response: Response) =>
  errorBodySchema.parse(await response.json()).error.code

async function signIn(h: Harness, address = email) {
  const response = await h.send('/auth/sign-in', { body: { email: address, password: PASSWORD } })
  expect(response.status).toBe(200)
  return sessionCookie(response)!
}

async function listSessions(h: Harness, cookie: string) {
  const response = await h.send('/auth/sessions', { method: 'GET', cookie })
  expect(response.status).toBe(200)
  const body = (await response.json()) as { sessions: unknown[] }
  return body.sessions.map((session) => sessionSchema.parse(session))
}

function revoke(h: Harness, cookie: string, id: string) {
  return h.send(`/auth/sessions/${id}`, { method: 'DELETE', cookie })
}

describe('account routes', () => {
  it.each(['test', 'production'] as const)(
    'clears cookies with the session attributes in %s',
    async (nodeEnv) => {
      const h = createHarness({ nodeEnv })
      const { cookie: first } = await signUp(h, email)
      const signedOut = await h.send('/auth/sign-out', { cookie: first })
      const second = await signIn(h)
      const current = (await listSessions(h, second))[0]!
      const revoked = await revoke(h, second, current.id)
      const third = await signIn(h)
      const deleted = await h.send('/auth/account/delete', { cookie: third, body: accountDelete })
      for (const response of [signedOut, revoked, deleted]) {
        expect(response.status).toBe(204)
        const line = response.headers.getSetCookie()[0]!
        expect(line).toContain('Max-Age=0')
        expect(line).toContain('HttpOnly')
        expect(line).toContain('SameSite=Lax')
        expect(line).toContain('Path=/')
        expect(line.includes('Secure')).toBe(nodeEnv === 'production')
      }
    },
  )

  it('changes the password, keeps the current session, and revokes the others', async () => {
    const h = createHarness()
    const { cookie } = await signUp(h, 'ann@example.com')
    const other = sessionCookie(
      await h.send('/auth/sign-in', { body: { email: 'ann@example.com', password: PASSWORD } }),
    ) as string
    const wrong = await h.send('/auth/password', {
      cookie,
      body: { currentPassword: 'wrong', newPassword: 'new password' },
    })
    expect(wrong.status).toBe(401)
    expect(errorBodySchema.parse(await wrong.json()).error.code).toBe('INVALID_CREDENTIALS')
    expect((await h.send('/me', { cookie })).status).toBe(200)
    expect((await h.send('/me', { cookie: other })).status).toBe(200)
    expect(
      (
        await h.send('/auth/password', {
          cookie,
          body: { currentPassword: PASSWORD, newPassword: 'new password' },
        })
      ).status,
    ).toBe(204)
    expect((await h.send('/me', { cookie })).status).toBe(200)
    expect((await h.send('/me', { cookie: other })).status).toBe(401)
    expect(
      (await h.send('/auth/sign-in', { body: { email: 'ann@example.com', password: PASSWORD } }))
        .status,
    ).toBe(401)
    expect(
      (
        await h.send('/auth/sign-in', {
          body: { email: 'ann@example.com', password: 'new password' },
        })
      ).status,
    ).toBe(200)
  })

  it('lists opaque live sessions and revokes the current session with a cleared cookie', async () => {
    const h = createHarness()
    const { cookie } = await signUp(h, 'ann@example.com')
    const res = await h.send('/auth/sessions', { method: 'GET', cookie })
    const body = (await res.json()) as { sessions: Array<{ id: string; current: boolean }> }
    expect(res.status).toBe(200)
    expect(body.sessions).toHaveLength(1)
    expect(body.sessions[0]?.current).toBe(true)
    expect(body.sessions[0]?.id).not.toBe(sha256(tokenOf(cookie!)))
    h.clock.time += HOUR
    const revoked = await h.send(`/auth/sessions/${body.sessions[0]?.id}`, {
      method: 'DELETE',
      cookie,
    })
    expect(revoked.status).toBe(204)
    expect(revoked.headers.getSetCookie()).toHaveLength(1)
    expect(revoked.headers.getSetCookie()[0]).toMatch(/Max-Age=0|Expires=Thu, 01 Jan 1970/i)
    expect((await h.send('/me', { cookie })).status).toBe(401)
  })

  it('requires matching email and password before deleting all account rows', async () => {
    const h = createHarness()
    const { cookie } = await signUp(h, 'ann@example.com')
    const user = h.database.select().from(users).get()
    const project = h.database.select().from(projects).get()
    h.database
      .insert(tasks)
      .values({ userId: user!.id, projectId: project!.id, title: 'one' })
      .run()
    const wrong = await h.send('/auth/account/delete', {
      cookie,
      body: { email: 'other@example.com', currentPassword: PASSWORD },
    })
    expect(wrong.status).toBe(400)
    expect(errorBodySchema.parse(await wrong.json()).error.code).toBe('VALIDATION_ERROR')
    const wrongPassword = await h.send('/auth/account/delete', {
      cookie,
      body: { email: 'ann@example.com', currentPassword: 'wrong' },
    })
    expect(wrongPassword.status).toBe(401)
    expect(errorBodySchema.parse(await wrongPassword.json()).error.code).toBe('INVALID_CREDENTIALS')
    expect((await h.send('/me', { cookie })).status).toBe(200)
    h.clock.time += HOUR
    const deleted = await h.send('/auth/account/delete', {
      cookie,
      body: { email: 'ann@example.com', currentPassword: PASSWORD },
    })
    expect(deleted.status).toBe(204)
    expect(deleted.headers.getSetCookie()).toHaveLength(1)
    expect(deleted.headers.getSetCookie()[0]).toMatch(/Max-Age=0|Expires=Thu, 01 Jan 1970/i)
    expect(h.database.select().from(users).all()).toHaveLength(0)
    expect(h.database.select().from(tasks).all()).toHaveLength(0)
    expect(h.database.select().from(sessions).all()).toHaveLength(0)
  })

  it('lists and revokes only live sessions owned by the caller', async () => {
    const h = createHarness()
    const { cookie: first } = await signUp(h, 'ann@example.com')
    h.clock.time += DAY
    const { cookie: foreign } = await signUp(h, 'bob@example.com')
    const second = sessionCookie(
      await h.send('/auth/sign-in', {
        body: { email: 'ann@example.com', password: PASSWORD },
      }),
    )!
    const list = async (cookie: string) => {
      const result = await h.send('/auth/sessions', { method: 'GET', cookie })
      expect(result.status).toBe(200)
      return ((await result.json()) as { sessions: Array<{ id: string; current: boolean }> })
        .sessions
    }
    const own = await list(first!)
    const other = await list(foreign!)
    expect(own.map((session) => session.current)).toEqual([true, false])
    const revoke = (id: string, cookie: string) =>
      h.send(`/auth/sessions/${id}`, { method: 'DELETE', cookie })
    expect((await revoke(other[0]!.id, first!)).status).toBe(404)
    h.clock.time += 30 * DAY - HOUR
    expect((await h.send('/me', { cookie: second })).status).toBe(200)
    expect((await h.send('/me', { cookie: foreign })).status).toBe(200)
    h.clock.time += HOUR
    expect((await list(second)).map((session) => session.current)).toEqual([true])
    expect((await revoke(own[0]!.id, second)).status).toBe(404)
    expect((await h.send('/me', { cookie: foreign })).status).toBe(200)
  })

  it('shares the account mutation attempt limit per user', async () => {
    const h = createHarness()
    const { cookie } = await signUp(h, 'ann@example.com')
    for (let i = 0; i < 9; i++) {
      expect((await h.send('/auth/sessions/missing', { method: 'DELETE', cookie })).status).toBe(
        404,
      )
    }
    expect(
      (
        await h.send('/auth/account/delete', {
          cookie,
          body: { email: 'other@example.com', currentPassword: PASSWORD },
        })
      ).status,
    ).toBe(400)
    const limited = await h.send('/auth/password', {
      cookie,
      body: { currentPassword: PASSWORD, newPassword: 'new password' },
    })
    expect(limited.status).toBe(429)
    expect(limited.headers.get('Retry-After')).toBe('900')
    expect((await h.send('/me', { cookie })).status).toBe(200)
    const { cookie: foreign } = await signUp(h, 'bob@example.com')
    expect((await revoke(h, foreign!, 'missing')).status).toBe(404)
  })

  it.each([
    ['/auth/password', passwordChange],
    ['/auth/account/delete', accountDelete],
  ] as const)(
    '%s rejects oversized, malformed, non-JSON and extra-field bodies',
    async (path, body) => {
      const h = createHarness()
      const app = createApp({ config: h.config, database: h.database })
      const signedUp = await sendTo(app, '/auth/sign-up', { body: { email, password: PASSWORD } })
      const cookie = sessionCookie(signedUp)!
      const oversized = await sendTo(app, path, {
        cookie,
        body: { ...body, extra: 'x'.repeat(16 * 1024) },
      })
      expect(oversized.status).toBe(413)
      expect(await errorCode(oversized)).toBe('PAYLOAD_TOO_LARGE')
      for (const raw of [
        { body: '{', contentType: 'application/json' },
        { body: JSON.stringify(body), contentType: 'text/plain' },
        { body: JSON.stringify({ ...body, unexpected: true }), contentType: 'application/json' },
      ]) {
        const response = await sendTo(app, path, { cookie, raw })
        expect(response.status).toBe(400)
        expect(await errorCode(response)).toBe('VALIDATION_ERROR')
      }
      expect((await sendTo(app, '/me', { cookie })).status).toBe(200)
      expect(h.database.select().from(users).all()).toHaveLength(1)
    },
  )

  it('rejects a short new password without ending the session', async () => {
    const h = createHarness()
    const { cookie } = await signUp(h, email)
    const response = await h.send('/auth/password', {
      cookie,
      body: { ...passwordChange, newPassword: 'short' },
    })
    expect(response.status).toBe(400)
    expect(await errorCode(response)).toBe('VALIDATION_ERROR')
    expect((await h.send('/me', { cookie })).status).toBe(200)
  })

  it('only permits one concurrent password change using the same verified hash', async () => {
    const h = createHarness()
    const { cookie } = await signUp(h, email)
    const verify = passwords.verifyPassword
    let verified = 0
    let release!: () => void
    const bothVerified = new Promise<void>((resolve) => {
      release = resolve
    })
    const spy = vi.spyOn(passwords, 'verifyPassword').mockImplementation(async (hash, password) => {
      const valid = await verify(hash, password)
      verified += 1
      if (verified === 2) release()
      await bothVerified
      return valid
    })
    const candidates = ['first new password', 'second new password']
    try {
      const responses = await Promise.all(
        candidates.map((newPassword) =>
          h.send('/auth/password', { cookie, body: { ...passwordChange, newPassword } }),
        ),
      )
      expect(responses.map((response) => response.status).sort()).toEqual([204, 401])
      expect(await errorCode(responses.find((response) => response.status === 401)!)).toBe(
        'INVALID_CREDENTIALS',
      )
      const winner = candidates[responses.findIndex((response) => response.status === 204)]!
      const row = h.database.select().from(users).get()!
      expect(await verify(row.passwordHash, winner)).toBe(true)
      expect((await h.send('/me', { cookie })).status).toBe(200)
    } finally {
      spy.mockRestore()
    }
  })

  it.each([
    ['/auth/password', passwordChange, false],
    ['/auth/password', passwordChange, true],
    ['/auth/account/delete', accountDelete, false],
    ['/auth/account/delete', accountDelete, true],
  ] as const)(
    '%s refuses a session revoked during verification (%j, renewal=%s)',
    async (path, body, renew) => {
      const h = createHarness()
      const { cookie } = await signUp(h, email)
      const other = await signIn(h)
      const current = (await listSessions(h, cookie!))[0]!
      if (renew) h.clock.time += HOUR
      const verify = passwords.verifyPassword
      const spy = vi
        .spyOn(passwords, 'verifyPassword')
        .mockImplementationOnce(async (hash, password) => {
          const valid = await verify(hash, password)
          expect((await revoke(h, other, current.id)).status).toBe(204)
          return valid
        })
      try {
        const response = await h.send(path, { cookie, body })
        expect(response.status).toBe(401)
        expect(await errorCode(response)).toBe('UNAUTHENTICATED')
        expect(response.headers.getSetCookie()).toEqual([])
        expect((await h.send('/me', { cookie: other })).status).toBe(200)
        expect((await h.send('/me', { cookie })).status).toBe(401)
        expect(await verify(h.database.select().from(users).get()!.passwordHash, PASSWORD)).toBe(
          true,
        )
      } finally {
        spy.mockRestore()
      }
    },
  )

  it('deletes all owned rows and both sessions, preserving the other account', async () => {
    const h = createHarness()
    const { cookie } = await signUp(h, email)
    const second = await signIn(h)
    const { cookie: other } = await signUp(h, 'bob@example.com')
    const ownUser = h.database.select().from(users).where(eq(users.email, email)).get()!
    const otherUser = h.database
      .select()
      .from(users)
      .where(eq(users.email, 'bob@example.com'))
      .get()!
    function seed(userId: string) {
      const project = h.database.insert(projects).values({ userId, name: 'Work' }).returning().get()
      const task = h.database
        .insert(tasks)
        .values({ userId, projectId: project.id, title: 'One' })
        .returning()
        .get()
      const label = h.database.insert(labels).values({ userId, name: 'Home' }).returning().get()
      const link = h.database
        .insert(taskLabels)
        .values({ taskId: task.id, labelId: label.id })
        .returning()
        .get()
      return { task, label, link }
    }
    seed(ownUser.id)
    const retained = seed(otherUser.id)
    const retainedProjects = h.database
      .select()
      .from(projects)
      .where(eq(projects.userId, otherUser.id))
      .all()
    const retainedSessions = h.database
      .select()
      .from(sessions)
      .where(eq(sessions.userId, otherUser.id))
      .all()
    const response = await h.send('/auth/account/delete', { cookie: second, body: accountDelete })
    expect(response.status).toBe(204)
    expect(h.database.select().from(users).all()).toEqual([otherUser])
    expect(h.database.select().from(projects).all()).toEqual(retainedProjects)
    expect(h.database.select().from(tasks).all()).toEqual([retained.task])
    expect(h.database.select().from(labels).all()).toEqual([retained.label])
    expect(h.database.select().from(taskLabels).all()).toEqual([retained.link])
    expect(h.database.select().from(sessions).all()).toEqual(retainedSessions)
    expect((await h.send('/me', { cookie })).status).toBe(401)
    expect((await h.send('/me', { cookie: second })).status).toBe(401)
    expect((await h.send('/me', { cookie: other })).status).toBe(200)
  })

  it('orders other sessions by renewal and revokes another owned live session only once', async () => {
    const h = createHarness()
    const { cookie } = await signUp(h, email)
    h.clock.time += HOUR
    const second = await signIn(h)
    h.clock.time += HOUR
    const third = await signIn(h)
    const initial = await listSessions(h, third)
    expect(initial.map((session) => session.current)).toEqual([true, false, false])
    h.clock.time += HOUR
    expect((await h.send('/me', { cookie })).status).toBe(200)
    const updated = await listSessions(h, third)
    expect(updated.map((session) => session.id)).toEqual([
      initial[0]!.id,
      initial[2]!.id,
      initial[1]!.id,
    ])
    expect(updated[1]!.renewedAt).toBe(new Date(h.clock.time).toISOString())
    const response = await revoke(h, third, updated[2]!.id)
    expect(response.status).toBe(204)
    expect(response.headers.getSetCookie()).toEqual([])
    expect((await revoke(h, third, updated[2]!.id)).status).toBe(404)
    expect((await h.send('/me', { cookie: second })).status).toBe(401)
    expect((await h.send('/me', { cookie: third })).status).toBe(200)
    expect((await h.send('/me', { cookie })).status).toBe(200)
  })

  it('refuses a sign-in whose verified password was reset before session creation', async () => {
    const h = createHarness()
    await signUp(h, 'ann@example.com')
    const verify = passwords.verifyPassword
    const spy = vi
      .spyOn(passwords, 'verifyPassword')
      .mockImplementationOnce(async (hash, password) => {
        const valid = await verify(hash, password)
        await resetPassword(h.database, 'ann@example.com')
        return valid
      })
    try {
      const result = await h.send('/auth/sign-in', {
        body: { email: 'ann@example.com', password: PASSWORD },
      })
      expect(result.status).toBe(401)
      expect(h.database.select().from(sessions).all()).toHaveLength(0)
    } finally {
      spy.mockRestore()
    }
  })

  it('operator reset replaces the password and revokes every session', async () => {
    const h = createHarness()
    const { cookie } = await signUp(h, 'ann@example.com')
    const { password } = await resetPassword(h.database, ' ANN@EXAMPLE.COM ')
    expect((await h.send('/me', { cookie })).status).toBe(401)
    expect(
      (await h.send('/auth/sign-in', { body: { email: 'ann@example.com', password: PASSWORD } }))
        .status,
    ).toBe(401)
    expect(
      (await h.send('/auth/sign-in', { body: { email: 'ann@example.com', password } })).status,
    ).toBe(200)
    await expect(resetPassword(h.database, 'missing@example.com')).rejects.toThrow(
      'No account exists',
    )
  })

  it('runs the reset CLI against the configured database and emits only password and audit', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'tasktalk-reset-'))
    const path = join(directory, 'account.db')
    const database = openDatabase(path)
    try {
      migrateDatabase(database)
      const h = createHarness({ database })
      const { cookie } = await signUp(h, email)
      await signIn(h)
      const user = database.select().from(users).get()!
      const result = spawnSync(
        process.execPath,
        ['--import', 'tsx', 'scripts/reset-password.ts', '--email', ' ANN@EXAMPLE.COM '],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            DATABASE_PATH: ` ${path} `,
            NODE_ENV: 'production',
            SESSION_SECRET: '',
          },
        },
      )
      expect(result.status).toBe(0)
      const password = result.stdout.trim()
      expect(password).toMatch(/^[\w-]{24}$/)
      const audit = JSON.parse(result.stderr.trim()) as object
      expect(audit).toEqual({
        userId: user.id,
        email,
        timestamp: expect.any(String),
        sessionsRevoked: 2,
      })
      expect(result.stderr).not.toContain(password)
      expect(result.stderr).not.toContain(user.passwordHash)
      expect((await h.send('/me', { cookie })).status).toBe(401)
      expect((await h.send('/auth/sign-in', { body: { email, password } })).status).toBe(200)
    } finally {
      closeDatabase(database)
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it.each([
    { args: [] },
    { args: ['--email'] },
    { args: ['--email', ' '] },
    { args: ['--email', '--anything'] },
    { args: ['--email', 'invalid'] },
  ])('refuses invalid reset arguments $args before creating a database', ({ args }) => {
    const directory = mkdtempSync(join(tmpdir(), 'tasktalk-reset-invalid-'))
    const path = join(directory, 'missing.db')
    try {
      const result = spawnSync(
        process.execPath,
        ['--import', 'tsx', 'scripts/reset-password.ts', ...args],
        {
          encoding: 'utf8',
          env: { ...process.env, DATABASE_PATH: path, NODE_ENV: 'production', SESSION_SECRET: '' },
        },
      )
      expect(result.status).toBe(1)
      expect(result.stdout).toBe('')
      expect(result.stderr).toContain('Usage:')
      expect(existsSync(path)).toBe(false)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})
