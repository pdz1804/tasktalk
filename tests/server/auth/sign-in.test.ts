import { describe, expect, it } from 'vitest'
import { errorBodySchema } from '../../../src/shared/errors.ts'
import { counts, createHarness, PASSWORD, sessionCookie, signUp } from './harness.ts'

const WINDOW = 15 * 60_000

async function seeded() {
  const h = createHarness()
  await signUp(h, 'ann@example.com')
  await signUp(h, 'bob@example.com', PASSWORD, { address: '10.0.0.9' })
  return h
}

const signIn = (
  h: Awaited<ReturnType<typeof seeded>>,
  email: string,
  password: string,
  address?: string,
) => h.send('/auth/sign-in', { body: { email, password }, address })

describe('sign-in', () => {
  it('opens a session for the right password, in any letter case of the email', async () => {
    const h = await seeded()
    const res = await signIn(h, ' ANN@example.com ', PASSWORD)
    expect(res.status).toBe(200)
    const body = (await res.json()) as { user: { id: string; email: string } }
    expect(body.user.email).toBe('ann@example.com')
    expect(sessionCookie(res)).toBeDefined()
    expect(counts(h.database).sessions).toBe(3)
  })

  it('gives the same status and body for a wrong password and an unknown email', async () => {
    const h = await seeded()
    const wrong = await signIn(h, 'ann@example.com', 'not the password')
    const unknown = await signIn(h, 'nobody@example.com', 'not the password')
    expect(wrong.status).toBe(401)
    expect(unknown.status).toBe(401)
    const wrongBody = await wrong.text()
    expect(wrongBody).toBe(await unknown.text())
    expect(errorBodySchema.parse(JSON.parse(wrongBody)).error.code).toBe('INVALID_CREDENTIALS')
    expect(sessionCookie(wrong)).toBeUndefined()
    expect(sessionCookie(unknown)).toBeUndefined()
    expect(counts(h.database).sessions).toBe(2)
  })

  it.each([
    ['an empty password', { email: 'ann@example.com', password: '' }],
    ['no password', { email: 'ann@example.com' }],
    ['a password over 128 characters', { email: 'ann@example.com', password: 'x'.repeat(129) }],
    ['an invalid email', { email: 'ann', password: PASSWORD }],
  ])('refuses %s with 400', async (_name, body) => {
    const h = await seeded()
    const res = await h.send('/auth/sign-in', { body })
    expect(res.status).toBe(400)
    expect(errorBodySchema.parse(await res.json()).error.code).toBe('VALIDATION_ERROR')
    expect(sessionCookie(res)).toBeUndefined()
  })

  describe('rate limit', () => {
    it('answers 429 after 10 failures, even for the right password, with no cookie', async () => {
      const h = await seeded()
      for (let i = 0; i < 10; i += 1) {
        expect((await signIn(h, 'ann@example.com', 'wrong password')).status).toBe(401)
      }
      const wrong = await signIn(h, 'ann@example.com', 'wrong password')
      expect(wrong.status).toBe(429)
      expect(errorBodySchema.parse(await wrong.json()).error.code).toBe('RATE_LIMITED')
      const right = await signIn(h, 'ann@example.com', PASSWORD)
      expect(right.status).toBe(429)
      expect(Number(right.headers.get('Retry-After'))).toBeGreaterThan(0)
      expect(sessionCookie(right)).toBeUndefined()
    })

    it('counts failures of an unknown email the same way', async () => {
      const h = await seeded()
      for (let i = 0; i < 10; i += 1) await signIn(h, 'nobody@example.com', 'wrong password')
      expect((await signIn(h, 'nobody@example.com', 'wrong password')).status).toBe(429)
    })

    it('does not block another email or another address', async () => {
      const h = await seeded()
      for (let i = 0; i < 10; i += 1) await signIn(h, 'ann@example.com', 'wrong password')
      expect((await signIn(h, 'ann@example.com', PASSWORD)).status).toBe(429)
      expect((await signIn(h, 'bob@example.com', PASSWORD)).status).toBe(200)
      expect((await signIn(h, 'ann@example.com', PASSWORD, '10.0.0.77')).status).toBe(200)
    })

    it('forgets the failures after a success and after 15 minutes', async () => {
      const h = await seeded()
      for (let i = 0; i < 9; i += 1) await signIn(h, 'ann@example.com', 'wrong password')
      expect((await signIn(h, 'ann@example.com', PASSWORD)).status).toBe(200)
      for (let i = 0; i < 9; i += 1) {
        expect((await signIn(h, 'ann@example.com', 'wrong password')).status).toBe(401)
      }

      await signIn(h, 'ann@example.com', 'wrong password')
      expect((await signIn(h, 'ann@example.com', PASSWORD)).status).toBe(429)
      h.clock.time += WINDOW + 1
      expect((await signIn(h, 'ann@example.com', PASSWORD)).status).toBe(200)
    })

    it('counts the email in its folded form', async () => {
      const h = await seeded()
      for (let i = 0; i < 5; i += 1) await signIn(h, 'ann@example.com', 'wrong password')
      for (let i = 0; i < 5; i += 1) await signIn(h, 'ANN@EXAMPLE.COM', 'wrong password')
      expect((await signIn(h, 'Ann@example.com', PASSWORD)).status).toBe(429)
    })
  })
})
