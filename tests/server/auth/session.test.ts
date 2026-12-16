import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { createAuth, type AuthEnv } from '../../../src/server/auth/index.ts'
import { sessions } from '../../../src/server/db/schema.ts'
import { createErrorHandler } from '../../../src/server/lib/errors.ts'
import { errorBodySchema } from '../../../src/shared/errors.ts'
import {
  createHarness,
  DAY,
  HOUR,
  PASSWORD,
  sendTo,
  sessionCookie,
  sessionSetCookie,
  sha256,
  signUp,
  tokenOf,
} from './harness.ts'

async function signedUp(email = 'ann@example.com') {
  const h = createHarness()
  const { res, cookie } = await signUp(h, email)
  const { user } = (await res.json()) as { user: { id: string; email: string } }
  return { h, cookie: cookie as string, user }
}

const code = async (res: Response) => errorBodySchema.parse(await res.json()).error.code

describe('session cookie', () => {
  it('is signed, HttpOnly, SameSite=Lax, on every path, for 30 days, and not Secure outside production', async () => {
    const { h } = await signedUp()
    const { res } = await signUp(h, 'bob@example.com')
    const line = sessionSetCookie(res) as string
    expect(line).toMatch(/HttpOnly/i)
    expect(line).toMatch(/SameSite=Lax/i)
    expect(line).toMatch(/Path=\//i)
    expect(line).toContain(`Max-Age=${30 * 24 * 3600}`)
    expect(line).not.toMatch(/Secure/i)
  })

  it('is Secure in production', async () => {
    const h = createHarness({ nodeEnv: 'production' })
    const { res } = await signUp(h, 'ann@example.com')
    expect(sessionSetCookie(res)).toMatch(/Secure/i)
  })

  it('carries a signature after the token and is refused when either part is changed', async () => {
    const { h, cookie } = await signedUp()
    expect(tokenOf(cookie)).toMatch(/^[\w-]{43}$/)
    expect((await h.send('/me', { cookie })).status).toBe(200)

    const value = cookie.slice(cookie.indexOf('=') + 1)
    const flipped = (text: string) => `${text.slice(0, -1)}${text.endsWith('A') ? 'B' : 'A'}`
    const name = cookie.slice(0, cookie.indexOf('='))
    for (const bad of [
      `${name}=${flipped(value)}`,
      `${name}=${value.replace(/^./, value.startsWith('a') ? 'b' : 'a')}`,
      `${name}=${tokenOf(cookie)}`,
      `${name}=garbage`,
      `${name}=`,
    ]) {
      const res = await h.send('/me', { cookie: bad })
      expect(res.status).toBe(401)
      expect(await code(res)).toBe('UNAUTHENTICATED')
    }
  })

  it('stays valid on a second auth instance with the same database and secret', async () => {
    const { h, cookie } = await signedUp()
    const second = h.mount(createAuth(h.database, h.config, { now: () => h.clock.time }))
    expect((await sendTo(second, '/me', { cookie })).status).toBe(200)
  })
})

describe('session storage', () => {
  it('holds only the SHA-256 of the token, never the token', async () => {
    const { h, cookie, user } = await signedUp()
    const token = tokenOf(cookie)
    const rows = h.database.select().from(sessions).all()
    expect(rows).toHaveLength(1)
    expect(rows[0]?.id).toBe(sha256(token))
    expect(rows[0]?.id).toMatch(/^[0-9a-f]{64}$/)
    expect(rows[0]?.userId).toBe(user.id)
    expect(JSON.stringify(rows)).not.toContain(token)
    expect(JSON.stringify(h.database.$client.prepare('select * from users').all())).not.toContain(
      token,
    )
  })

  it('gives every sign-in its own token', async () => {
    const { h } = await signedUp()
    const a = await h.send('/auth/sign-in', {
      body: { email: 'ann@example.com', password: PASSWORD },
    })
    const b = await h.send('/auth/sign-in', {
      body: { email: 'ann@example.com', password: PASSWORD },
    })
    expect(tokenOf(sessionCookie(a) as string)).not.toBe(tokenOf(sessionCookie(b) as string))
  })
})

describe('GET /me and requireUser', () => {
  it('answers 200 with the user and no hash', async () => {
    const { h, cookie, user } = await signedUp()
    const res = await h.send('/me', { cookie })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ user })
  })

  it('answers 401 without a cookie', async () => {
    const { h } = await signedUp()
    const res = await h.send('/me')
    expect(res.status).toBe(401)
    expect(await code(res)).toBe('UNAUTHENTICATED')
  })

  it('sets userId for the routes behind it, and answers 401 otherwise', async () => {
    const { h, cookie, user } = await signedUp()
    const ok = await h.send('/protected', { cookie })
    expect(await ok.json()).toEqual({ userId: user.id })
    expect((await h.send('/protected')).status).toBe(401)
  })

  it('opens each account with its own cookie only', async () => {
    const { h, cookie: annCookie, user: ann } = await signedUp('ann@example.com')
    const { cookie: bobCookie, user: bob } = await (async () => {
      const { res, cookie } = await signUp(h, 'bob@example.com')
      return { cookie: cookie as string, user: ((await res.json()) as { user: typeof ann }).user }
    })()
    expect(
      ((await (await h.send('/me', { cookie: annCookie })).json()) as { user: typeof ann }).user.id,
    ).toBe(ann.id)
    expect(
      ((await (await h.send('/me', { cookie: bobCookie })).json()) as { user: typeof ann }).user.id,
    ).toBe(bob.id)
  })

  it('does not need an Origin for a read', async () => {
    const { h, cookie } = await signedUp()
    expect((await h.send('/me', { cookie, origin: null })).status).toBe(200)
  })
})

describe('session lifetime', () => {
  it('expires 30 days after sign-in and removes the row when it is met', async () => {
    const { h, cookie } = await signedUp()
    const [row] = h.database.select().from(sessions).all()
    expect(Date.parse(row?.expiresAt as string) - h.clock.time).toBe(30 * DAY)

    h.clock.time += 30 * DAY - 1
    expect((await h.send('/me', { cookie })).status).toBe(200)

    // The use above renewed it, so measure from there.
    h.clock.time += 30 * DAY
    const res = await h.send('/me', { cookie })
    expect(res.status).toBe(401)
    expect(await code(res)).toBe('UNAUTHENTICATED')
    expect(h.database.select().from(sessions).all()).toHaveLength(0)
  })

  it('expires without use after exactly 30 days', async () => {
    const { h, cookie } = await signedUp()
    h.clock.time += 30 * DAY
    expect((await h.send('/me', { cookie })).status).toBe(401)
    expect(h.database.select().from(sessions).all()).toHaveLength(0)
  })

  it('does not write on a use within the hour', async () => {
    const { h, cookie } = await signedUp()
    const before = h.database.select().from(sessions).all()
    h.clock.time += HOUR - 1
    const res = await h.send('/me', { cookie })
    expect(res.status).toBe(200)
    expect(h.database.select().from(sessions).all()).toEqual(before)
    expect(sessionSetCookie(res)).toBeUndefined()
  })

  it('slides the expiry and the cookie once an hour has passed', async () => {
    const { h, cookie } = await signedUp()
    h.clock.time += HOUR
    const res = await h.send('/me', { cookie })
    expect(res.status).toBe(200)
    const [row] = h.database.select().from(sessions).all()
    expect(Date.parse(row?.expiresAt as string)).toBe(h.clock.time + 30 * DAY)
    expect(Date.parse(row?.renewedAt as string)).toBe(h.clock.time)
    const renewed = sessionSetCookie(res)
    expect(renewed).toContain(`Max-Age=${30 * 24 * 3600}`)
    expect(sessionCookie(res)).toBe(cookie)

    h.clock.time += HOUR - 1
    expect(sessionSetCookie(await h.send('/me', { cookie }))).toBeUndefined()
  })

  it('keeps a person signed in who uses the app every day', async () => {
    const { h, cookie } = await signedUp()
    for (let day = 0; day < 90; day += 1) {
      h.clock.time += DAY
      expect((await h.send('/me', { cookie })).status).toBe(200)
    }
  })
})

describe('sign-out', () => {
  it('deletes the row, clears the cookie and makes the old cookie useless', async () => {
    const { h, cookie } = await signedUp()
    const res = await h.send('/auth/sign-out', { cookie })
    expect(res.status).toBe(204)
    expect(await res.text()).toBe('')
    expect(sessionSetCookie(res)).toMatch(/Max-Age=0|Expires=Thu, 01 Jan 1970/i)
    expect(h.database.select().from(sessions).all()).toHaveLength(0)

    const after = await h.send('/me', { cookie })
    expect(after.status).toBe(401)
    expect(await code(after)).toBe('UNAUTHENTICATED')
  })

  it('answers 204 again, with no cookie, and with a cookie that was changed', async () => {
    const { h, cookie } = await signedUp()
    expect((await h.send('/auth/sign-out', { cookie })).status).toBe(204)
    expect((await h.send('/auth/sign-out', { cookie })).status).toBe(204)
    expect((await h.send('/auth/sign-out')).status).toBe(204)
    expect((await h.send('/auth/sign-out', { cookie: `${cookie}x` })).status).toBe(204)
  })

  it('ends only its own session', async () => {
    const { h, cookie } = await signedUp()
    const other = sessionCookie(
      await h.send('/auth/sign-in', { body: { email: 'ann@example.com', password: PASSWORD } }),
    ) as string
    await h.send('/auth/sign-out', { cookie })
    expect((await h.send('/me', { cookie })).status).toBe(401)
    expect((await h.send('/me', { cookie: other })).status).toBe(200)
    expect(
      h.database
        .select()
        .from(sessions)
        .where(eq(sessions.id, sha256(tokenOf(other))))
        .all(),
    ).toHaveLength(1)
  })

  it('removes an expired session too', async () => {
    const { h, cookie } = await signedUp()
    h.clock.time += 31 * DAY
    expect((await h.send('/auth/sign-out', { cookie })).status).toBe(204)
    expect(h.database.select().from(sessions).all()).toHaveLength(0)
  })
})

describe('error handling on a bare app', () => {
  it('lets the host app map the errors', async () => {
    const { h } = await signedUp()
    const app = new Hono<AuthEnv>()
      .onError(createErrorHandler(() => {}))
      .route('/api', h.auth.routes)
    expect((await sendTo(app, '/me')).status).toBe(401)
  })
})
