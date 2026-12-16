import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { projects, sessions, users } from '../../../src/server/db/schema.ts'
import { errorBodySchema } from '../../../src/shared/errors.ts'
import { counts, createHarness, PASSWORD, sessionCookie, signUp } from './harness.ts'

async function errorOf(res: Response) {
  return errorBodySchema.parse(await res.json()).error
}

describe('sign-up', () => {
  it('creates the user, the Inbox and a session, and answers 201 with the user only', async () => {
    const h = createHarness()
    const { res, cookie } = await signUp(h, 'Ann@Example.com')
    expect(res.status).toBe(201)
    const body = (await res.json()) as { user: { id: string; email: string } }
    expect(Object.keys(body)).toEqual(['user'])
    expect(Object.keys(body.user).sort()).toEqual(['email', 'id'])
    expect(body.user.email).toBe('ann@example.com')
    expect(cookie).toBeDefined()

    const [row] = h.database.select().from(users).all()
    expect(row?.id).toBe(body.user.id)
    expect(row?.email).toBe('ann@example.com')
    expect(row?.passwordHash.startsWith('$argon2id$')).toBe(true)
    expect(row?.passwordHash).not.toContain(PASSWORD)

    const owned = h.database.select().from(projects).where(eq(projects.userId, body.user.id)).all()
    expect(owned.map((p) => [p.name, p.isInbox])).toEqual([['Inbox', true]])
    expect(
      h.database.select().from(sessions).where(eq(sessions.userId, body.user.id)).all(),
    ).toHaveLength(1)
  })

  it('accepts passwords of exactly 8 and 128 characters', async () => {
    const h = createHarness()
    expect((await signUp(h, 'a@example.com', 'x'.repeat(8))).res.status).toBe(201)
    expect((await signUp(h, 'b@example.com', 'x'.repeat(128))).res.status).toBe(201)
  })

  it('refuses an email that is taken, in any letter case, and changes nothing', async () => {
    const h = createHarness()
    await signUp(h, 'ann@example.com')
    const before = counts(h.database)
    const { res, cookie } = await signUp(h, 'ANN@Example.COM')
    expect(res.status).toBe(409)
    const error = await errorOf(res)
    expect(error.code).toBe('EMAIL_TAKEN')
    expect(error.fields?.email).toBeTruthy()
    expect(cookie).toBeUndefined()
    expect(counts(h.database)).toEqual(before)
  })

  it.each([
    ['an empty email', { email: '', password: PASSWORD }, 'email'],
    ['an email with no domain', { email: 'ann', password: PASSWORD }, 'email'],
    [
      'an email of 254+ characters',
      { email: `${'a'.repeat(250)}@example.com`, password: PASSWORD },
      'email',
    ],
    ['no email', { password: PASSWORD }, 'email'],
    ['an empty password', { email: 'ann@example.com', password: '' }, 'password'],
    [
      'a password of 7 characters',
      { email: 'ann@example.com', password: 'x'.repeat(7) },
      'password',
    ],
    [
      'a password of 129 characters',
      { email: 'ann@example.com', password: 'x'.repeat(129) },
      'password',
    ],
    ['no password', { email: 'ann@example.com' }, 'password'],
  ])('refuses %s with the field named and creates nothing', async (_name, body, field) => {
    const h = createHarness()
    const res = await h.send('/auth/sign-up', { body })
    expect(res.status).toBe(400)
    const error = await errorOf(res)
    expect(error.code).toBe('VALIDATION_ERROR')
    expect(error.fields?.[field]).toBeTruthy()
    expect(sessionCookie(res)).toBeUndefined()
    expect(counts(h.database)).toEqual({ users: 0, projects: 0, sessions: 0 })
  })

  it('refuses a body that is not JSON', async () => {
    const h = createHarness()
    const res = await h.send('/auth/sign-up', {
      raw: { body: '{nope', contentType: 'application/json' },
    })
    expect(res.status).toBe(400)
    expect((await errorOf(res)).code).toBe('VALIDATION_ERROR')
    expect(counts(h.database).users).toBe(0)
  })

  it('leaves no user behind when the Inbox cannot be written', async () => {
    const h = createHarness()
    h.database.$client.exec(
      "CREATE TRIGGER no_projects BEFORE INSERT ON projects BEGIN SELECT RAISE(ABORT, 'refused'); END",
    )
    const res = await h.send('/auth/sign-up', {
      body: { email: 'ann@example.com', password: PASSWORD },
    })
    expect(res.status).toBe(500)
    expect((await errorOf(res)).code).toBe('INTERNAL')
    expect(counts(h.database)).toEqual({ users: 0, projects: 0, sessions: 0 })
  })

  describe('rate limit', () => {
    it('refuses the 11th attempt from one address, even a valid one, and creates no user', async () => {
      const h = createHarness()
      for (let i = 0; i < 10; i += 1) {
        const { res } = await signUp(h, `person${i}@example.com`)
        expect(res.status).toBe(201)
      }
      const before = counts(h.database)
      const { res, cookie } = await signUp(h, 'eleventh@example.com')
      expect(res.status).toBe(429)
      expect((await errorOf(res)).code).toBe('RATE_LIMITED')
      expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0)
      expect(cookie).toBeUndefined()
      expect(counts(h.database)).toEqual(before)
    })

    it('counts refused attempts too, and leaves other addresses alone', async () => {
      const h = createHarness()
      for (let i = 0; i < 10; i += 1) {
        await h.send('/auth/sign-up', { body: { email: 'bad', password: 'x' } })
      }
      expect((await signUp(h, 'ann@example.com')).res.status).toBe(429)
      expect(
        (await signUp(h, 'ann@example.com', PASSWORD, { address: '10.0.0.2' })).res.status,
      ).toBe(201)
    })

    it('ignores forwarded headers when it picks the address', async () => {
      const h = createHarness()
      for (let i = 0; i < 10; i += 1) {
        await h.send('/auth/sign-up', {
          body: { email: 'bad', password: 'x' },
        })
      }
      const res = await h.app.request(
        'http://localhost:4310/api/auth/sign-up',
        {
          method: 'POST',
          headers: {
            Host: 'localhost:4310',
            Origin: 'http://localhost:4310',
            'Content-Type': 'application/json',
            'X-Forwarded-For': '203.0.113.9',
          },
          body: JSON.stringify({ email: 'ann@example.com', password: PASSWORD }),
        },
        { incoming: { socket: { remoteAddress: '10.0.0.1' } } },
      )
      expect(res.status).toBe(429)
    })

    it('lets the address try again once 15 minutes have passed', async () => {
      const h = createHarness()
      for (let i = 0; i < 10; i += 1) await signUp(h, `p${i}@example.com`)
      expect((await signUp(h, 'late@example.com')).res.status).toBe(429)
      h.clock.time += 15 * 60_000 + 1
      expect((await signUp(h, 'late@example.com')).res.status).toBe(201)
    })
  })
})
