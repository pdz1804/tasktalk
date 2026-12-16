export interface RateLimiterOptions {
  /** Hits allowed per key inside one window. */
  limit: number
  windowMs: number
  /** Clock, replaced in tests. */
  now?: () => number
}

export interface RateLimitResult {
  allowed: boolean
  /** Hits left in this window after this one (0 when refused). */
  remaining: number
  /** Milliseconds until the window of this key ends. */
  retryAfterMs: number
}

export interface RateLimiter {
  /** Counts one hit for the key and says whether it is still inside the limit. */
  hit(key: string): RateLimitResult
  /** Looks without counting. */
  peek(key: string): RateLimitResult
  /** Forgets the key, for example after a successful sign-in. */
  reset(key: string): void
}

interface Entry {
  count: number
  windowEnd: number
}

/**
 * A fixed-window counter held in memory, so it belongs to one process. That is by design for one
 * computer and one server; see the architecture overview.
 */
export function createRateLimiter({
  limit,
  windowMs,
  now = Date.now,
}: RateLimiterOptions): RateLimiter {
  const entries = new Map<string, Entry>()
  let sweptAt = now()

  // Drop finished windows now and then so keys that never come back do not pile up.
  function sweep(time: number): void {
    if (time - sweptAt < windowMs) return
    sweptAt = time
    for (const [key, entry] of entries) if (entry.windowEnd <= time) entries.delete(key)
  }

  function current(key: string, time: number): Entry | undefined {
    const entry = entries.get(key)
    if (entry && entry.windowEnd > time) return entry
    return undefined
  }

  function result(entry: Entry | undefined, time: number, counted: boolean): RateLimitResult {
    const count = entry?.count ?? 0
    return {
      // After a hit the count includes that hit, so it may equal the limit. A look has counted
      // nothing yet, so it needs room for one more.
      allowed: counted ? count <= limit : count < limit,
      remaining: Math.max(0, limit - count),
      retryAfterMs: entry ? entry.windowEnd - time : 0,
    }
  }

  return {
    hit(key) {
      const time = now()
      sweep(time)
      const entry = current(key, time) ?? { count: 0, windowEnd: time + windowMs }
      entry.count += 1
      entries.set(key, entry)
      return result(entry, time, true)
    },
    peek(key) {
      const time = now()
      return result(current(key, time), time, false)
    },
    reset(key) {
      entries.delete(key)
    },
  }
}
