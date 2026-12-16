import { hc } from 'hono/client'
import { describe, expect, it } from 'vitest'
import { app, createApp, type AppType } from '../../src/server/app.ts'
import { errorBodySchema } from '../../src/shared/errors.ts'

describe('health route', () => {
  it('answers 200 with ok', async () => {
    const res = await createApp().request('/api/health')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
  })

  it('needs no session and no origin', async () => {
    const res = await createApp().request('/api/health', {
      headers: { Origin: 'https://other.example' },
    })
    expect(res.status).toBe(200)
  })

  it('is on the exported app too', async () => {
    expect((await app.request('/api/health')).status).toBe(200)
  })

  it('is typed for the browser client through AppType', async () => {
    const served = createApp()
    const api = hc<AppType>('http://localhost', {
      fetch: (input: RequestInfo | URL, init?: RequestInit) => served.request(input, init),
    })
    const res = await api.api.health.$get()
    expect((await res.json()).ok).toBe(true)
  })

  it('answers an unknown API path with the error body', async () => {
    const res = await createApp().request('/api/nothing')
    expect(res.status).toBe(404)
    expect(errorBodySchema.parse(await res.json()).error.code).toBe('NOT_FOUND')
  })

  it('answers a route that throws with INTERNAL and no detail', async () => {
    const logged: unknown[] = []
    const failing = createApp({ log: (_message, error) => logged.push(error) })
    failing.get('/boom', () => {
      throw new Error('disk path C:/secret')
    })
    const res = await failing.request('/api/boom')
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('secret')
    expect(logged).toHaveLength(1)
  })
})
