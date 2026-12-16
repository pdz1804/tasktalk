import { describe, expect, it } from 'vitest'
import { createRateLimiter } from '../../../src/server/lib/rate-limit.ts'

function limiter(limit = 3, windowMs = 1000) {
  const clock = { time: 10_000 }
  return { clock, limiter: createRateLimiter({ limit, windowMs, now: () => clock.time }) }
}

describe('rate limiter', () => {
  it('allows the limit and refuses the next hit', () => {
    const { limiter: l } = limiter(3)
    expect([1, 2, 3].map(() => l.hit('a').allowed)).toEqual([true, true, true])
    const fourth = l.hit('a')
    expect(fourth.allowed).toBe(false)
    expect(fourth.remaining).toBe(0)
    expect(l.hit('a').allowed).toBe(false)
  })

  it('counts down what is left', () => {
    const { limiter: l } = limiter(3)
    expect(l.hit('a').remaining).toBe(2)
    expect(l.hit('a').remaining).toBe(1)
    expect(l.hit('a').remaining).toBe(0)
  })

  it('keeps one count for each key', () => {
    const { limiter: l } = limiter(1)
    expect(l.hit('a').allowed).toBe(true)
    expect(l.hit('a').allowed).toBe(false)
    expect(l.hit('b').allowed).toBe(true)
  })

  it('starts a new window when the old one has ended', () => {
    const { limiter: l, clock } = limiter(2, 1000)
    l.hit('a')
    l.hit('a')
    expect(l.hit('a').allowed).toBe(false)
    clock.time += 999
    expect(l.hit('a').allowed).toBe(false)
    clock.time += 1
    const fresh = l.hit('a')
    expect(fresh.allowed).toBe(true)
    expect(fresh.remaining).toBe(1)
  })

  it('does not stretch the window with later hits', () => {
    const { limiter: l, clock } = limiter(2, 1000)
    l.hit('a')
    clock.time += 900
    l.hit('a')
    clock.time += 100
    expect(l.hit('a').allowed).toBe(true)
  })

  it('says how long until the window ends', () => {
    const { limiter: l, clock } = limiter(1, 1000)
    expect(l.hit('a').retryAfterMs).toBe(1000)
    clock.time += 400
    expect(l.hit('a').retryAfterMs).toBe(600)
  })

  it('forgets a key on reset', () => {
    const { limiter: l } = limiter(1)
    l.hit('a')
    expect(l.hit('a').allowed).toBe(false)
    l.reset('a')
    expect(l.hit('a').allowed).toBe(true)
    l.reset('never-seen')
  })

  it('peek looks without counting, and says whether one more hit fits', () => {
    const { limiter: l } = limiter(2)
    expect(l.peek('a')).toEqual({ allowed: true, remaining: 2, retryAfterMs: 0 })
    l.hit('a')
    l.hit('a')
    expect(l.peek('a').allowed).toBe(false)
    expect(l.peek('a').remaining).toBe(0)
    expect(l.peek('a').allowed).toBe(false)
    l.reset('a')
    expect(l.peek('a').allowed).toBe(true)
  })

  it('peek ignores a window that has ended', () => {
    const { limiter: l, clock } = limiter(1, 1000)
    l.hit('a')
    expect(l.peek('a').allowed).toBe(false)
    clock.time += 1000
    expect(l.peek('a')).toEqual({ allowed: true, remaining: 1, retryAfterMs: 0 })
  })

  it('drops windows of keys that never come back', () => {
    const { limiter: l, clock } = limiter(1, 1000)
    l.hit('gone')
    clock.time += 5000
    l.hit('other') // the sweep runs on this hit
    expect(l.hit('gone').allowed).toBe(true)
  })
})
