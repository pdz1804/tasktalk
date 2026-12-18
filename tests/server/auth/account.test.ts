import { describe, expect, it } from 'vitest'
import { projects, sessions, tasks, users } from '../../../src/server/db/schema.ts'
import { errorBodySchema } from '../../../src/shared/errors.ts'
import { createHarness, PASSWORD, sessionCookie, signUp } from './harness.ts'

describe('account routes', () => {
  it('changes the password, keeps the current session, and revokes the others', async () => {
    const h = createHarness()
    const { cookie } = await signUp(h, 'ann@example.com')
    const other = sessionCookie(
      await h.send('/auth/sign-in', { body: { email: 'ann@example.com', password: PASSWORD } }),
    ) as string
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
    expect(body.sessions[0]?.id).not.toContain(cookie)
    const revoked = await h.send(`/auth/sessions/${body.sessions[0]?.id}`, {
      method: 'DELETE',
      cookie,
    })
    expect(revoked.status).toBe(204)
    expect(revoked.headers.getSetCookie().join(';')).toMatch(/Max-Age=0|Expires=Thu, 01 Jan 1970/i)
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
    const deleted = await h.send('/auth/account/delete', {
      cookie,
      body: { email: 'ann@example.com', currentPassword: PASSWORD },
    })
    expect(deleted.status).toBe(204)
    expect(h.database.select().from(users).all()).toHaveLength(0)
    expect(h.database.select().from(tasks).all()).toHaveLength(0)
    expect(h.database.select().from(sessions).all()).toHaveLength(0)
  })
})
