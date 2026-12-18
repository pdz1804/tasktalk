import { describe, expect, it, vi } from 'vitest'
import * as passwords from '../../../src/server/auth/password.ts'
import { resetPassword } from '../../../scripts/reset-password.ts'
import { projects, sessions, tasks, users } from '../../../src/server/db/schema.ts'
import { errorBodySchema } from '../../../src/shared/errors.ts'
import {
  createHarness,
  DAY,
  HOUR,
  PASSWORD,
  sessionCookie,
  sha256,
  signUp,
  tokenOf,
} from './harness.ts'

describe('account routes', () => {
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
})
