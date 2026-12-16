import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { projects, sessions, users } from '../../../src/server/db/schema.ts'
import { errorBodySchema } from '../../../src/shared/errors.ts'
import { counts, createHarness, DAY, PASSWORD, signUp } from './harness.ts'

describe('sign-in under parallel requests', () => {
  it('counts every attempt before hashing: 40 wrong passwords give 10 x 401 and 30 x 429', async () => {
    const h = createHarness()
    await signUp(h, 'ann@example.com')
    const results = await Promise.all(
      Array.from({ length: 40 }, () =>
        h.send('/auth/sign-in', { body: { email: 'ann@example.com', password: 'wrong password' } }),
      ),
    )
    const statuses = results.map((res) => res.status)
    expect(statuses.filter((s) => s === 401)).toHaveLength(10)
    expect(statuses.filter((s) => s === 429)).toHaveLength(30)
  })

  it('never lets the right password in after the 10th attempt', async () => {
    const h = createHarness()
    await signUp(h, 'ann@example.com')
    const before = counts(h.database).sessions
    const results = await Promise.all(
      Array.from({ length: 40 }, (_, i) =>
        h.send('/auth/sign-in', {
          body: { email: 'ann@example.com', password: i === 25 ? PASSWORD : 'wrong password' },
        }),
      ),
    )
    expect(results[25]?.status).toBe(429)
    expect(results.filter((res) => res.status === 200)).toHaveLength(0)
    expect(counts(h.database).sessions).toBe(before)
  })
})

describe('request size', () => {
  it('refuses a 20 MB body with 413 before reading it', async () => {
    const h = createHarness()
    const res = await h.send('/auth/sign-up', {
      raw: { body: 'x'.repeat(20 * 1024 * 1024), contentType: 'application/json' },
    })
    expect(res.status).toBe(413)
    expect(errorBodySchema.parse(await res.json()).error.code).toBe('PAYLOAD_TOO_LARGE')
    expect(counts(h.database).users).toBe(0)
  })

  it('refuses a big sign-in body too', async () => {
    const h = createHarness()
    const res = await h.send('/auth/sign-in', {
      body: { email: 'ann@example.com', password: 'x'.repeat(20_000) },
    })
    expect(res.status).toBe(413)
  })
})

describe('session housekeeping', () => {
  it('removes sessions that have ended when somebody signs in', async () => {
    const h = createHarness()
    await signUp(h, 'ann@example.com')
    await signUp(h, 'bob@example.com')
    expect(counts(h.database).sessions).toBe(2)
    h.clock.time += 31 * DAY
    const res = await h.send('/auth/sign-in', {
      body: { email: 'ann@example.com', password: PASSWORD },
    })
    expect(res.status).toBe(200)
    expect(counts(h.database).sessions).toBe(1)
  })

  it('removes the sessions and the Inbox of a user who is deleted', async () => {
    const h = createHarness()
    const { res } = await signUp(h, 'ann@example.com')
    const { user } = (await res.json()) as { user: { id: string } }
    h.database.delete(users).where(eq(users.id, user.id)).run()
    expect(h.database.select().from(sessions).all()).toHaveLength(0)
    expect(h.database.select().from(projects).all()).toHaveLength(0)
  })
})
