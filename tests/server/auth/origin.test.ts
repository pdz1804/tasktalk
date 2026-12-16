import { describe, expect, it } from 'vitest'
import { sessions } from '../../../src/server/db/schema.ts'
import { errorBodySchema } from '../../../src/shared/errors.ts'
import { counts, createHarness, PASSWORD, sessionCookie, signUp } from './harness.ts'

const body = { email: 'ann@example.com', password: PASSWORD }
const form = {
  body: 'email=ann%40example.com&password=correct+horse+battery',
  contentType: 'application/x-www-form-urlencoded',
}

async function expectRefused(res: Response) {
  expect(res.status).toBe(403)
  expect(errorBodySchema.parse(await res.json()).error.code).toBe('FORBIDDEN_ORIGIN')
}

describe('origin guard', () => {
  it('refuses a JSON change from a foreign origin and changes nothing', async () => {
    const h = createHarness()
    const res = await h.send('/auth/sign-up', { body, origin: 'https://evil.example' })
    await expectRefused(res)
    expect(sessionCookie(res)).toBeUndefined()
    expect(counts(h.database)).toEqual({ users: 0, projects: 0, sessions: 0 })
  })

  it('refuses a JSON change with no Origin', async () => {
    const h = createHarness()
    await expectRefused(await h.send('/auth/sign-up', { body, origin: null }))
    expect(counts(h.database).users).toBe(0)
  })

  it('refuses form content types, foreign or without an Origin', async () => {
    const h = createHarness()
    await expectRefused(
      await h.send('/auth/sign-up', { raw: form, origin: 'https://evil.example' }),
    )
    await expectRefused(await h.send('/auth/sign-up', { raw: form, origin: null }))
    await expectRefused(
      await h.send('/auth/sign-in', {
        raw: { body: 'a=b', contentType: 'multipart/form-data; boundary=x' },
        origin: 'https://evil.example',
      }),
    )
    await expectRefused(
      await h.send('/auth/sign-in', {
        raw: { body: 'hello', contentType: 'text/plain' },
        origin: null,
      }),
    )
    expect(counts(h.database).users).toBe(0)
  })

  it.each(['null', 'not a url', 'http://localhost:4311', 'https://localhost:4310.evil.example'])(
    'refuses the Origin %s when the Host is localhost:4310',
    async (origin) => {
      const h = createHarness()
      await expectRefused(await h.send('/auth/sign-up', { body, origin }))
    },
  )

  it('accepts an Origin whose host equals the Host header', async () => {
    const h = createHarness()
    expect((await h.send('/auth/sign-up', { body, origin: 'http://localhost:4310' })).status).toBe(
      201,
    )
    expect((await h.send('/auth/sign-in', { body, origin: 'https://LOCALHOST:4310' })).status).toBe(
      200,
    )
  })

  it('accepts an Origin listed in APP_ORIGINS and refuses one that is not', async () => {
    const h = createHarness({ appOrigins: 'https://app.example.org, http://localhost:4311' })
    expect(
      (await h.send('/auth/sign-up', { body, origin: 'https://app.example.org' })).status,
    ).toBe(201)
    expect((await h.send('/auth/sign-in', { body, origin: 'http://localhost:4311' })).status).toBe(
      200,
    )
    await expectRefused(
      await h.send('/auth/sign-in', { body, origin: 'https://app.example.org:8443' }),
    )
    await expectRefused(await h.send('/auth/sign-in', { body, origin: 'http://app.example.org' }))
  })

  it('guards sign-out too, and keeps the session when it refuses', async () => {
    const h = createHarness()
    const { cookie } = await signUp(h, 'ann@example.com')
    await expectRefused(await h.send('/auth/sign-out', { cookie, origin: 'https://evil.example' }))
    await expectRefused(await h.send('/auth/sign-out', { cookie, origin: null }))
    expect(h.database.select().from(sessions).all()).toHaveLength(1)
    expect((await h.send('/auth/sign-out', { cookie })).status).toBe(204)
  })

  it('does not count a refused request against a rate limit', async () => {
    const h = createHarness()
    for (let i = 0; i < 12; i += 1)
      await h.send('/auth/sign-up', { body, origin: 'https://evil.example' })
    expect((await h.send('/auth/sign-up', { body })).status).toBe(201)
  })

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
    'guards %s when mounted on any route',
    async (method) => {
      const h = createHarness()
      const route = method === 'POST' ? '/auth/sign-in' : '/changes'
      await expectRefused(await h.send(route, { method, origin: 'https://evil.example' }))
      await expectRefused(await h.send(route, { method, origin: null }))
    },
  )

  it.each(['PUT', 'PATCH', 'DELETE'])(
    'lets a %s through with a matching Origin',
    async (method) => {
      const h = createHarness()
      expect((await h.send('/changes', { method })).status).toBe(200)
    },
  )

  it('leaves reads alone', async () => {
    const h = createHarness()
    expect((await h.send('/protected', { origin: 'https://evil.example' })).status).toBe(401)
  })
})
