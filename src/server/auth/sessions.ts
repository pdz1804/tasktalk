import { eq, inArray, lte } from 'drizzle-orm'
import { sessions } from '../db/schema.ts'
import type { Db } from '../types.ts'
import { hashToken, newToken } from './tokens.ts'

export const SESSION_LIFETIME_MS = 30 * 24 * 3_600_000
/** A session is renewed at most this often, so a busy page does not write on every request. */
export const SESSION_RENEW_AFTER_MS = 3_600_000

export interface Session {
  userId: string
  /** True when this use moved the expiry on, so the cookie's own lifetime must move too. */
  renewed: boolean
}

/** Opens a session and returns the token for the cookie; only its hash is written. */
export function createSession(db: Db, userId: string, now: number): string {
  const token = newToken()
  db.insert(sessions)
    .values({
      id: hashToken(token),
      userId,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + SESSION_LIFETIME_MS).toISOString(),
      renewedAt: new Date(now).toISOString(),
    })
    .run()
  return token
}

/**
 * The person a token belongs to, or undefined for an unknown or expired one. An expired row is
 * deleted when met; a live one slides forward when it was last renewed an hour ago or more.
 */
export function findSession(db: Db, token: string, now: number): Session | undefined {
  const id = hashToken(token)
  const row = db.select().from(sessions).where(eq(sessions.id, id)).get()
  if (!row) return undefined
  if (Date.parse(row.expiresAt) <= now) {
    db.delete(sessions).where(eq(sessions.id, id)).run()
    return undefined
  }
  const renewed = now - Date.parse(row.renewedAt) >= SESSION_RENEW_AFTER_MS
  if (renewed) {
    db.update(sessions)
      .set({
        expiresAt: new Date(now + SESSION_LIFETIME_MS).toISOString(),
        renewedAt: new Date(now).toISOString(),
      })
      .where(eq(sessions.id, id))
      .run()
  }
  return { userId: row.userId, renewed }
}

/** Ends the session of a token; a token that matches nothing is not an error. */
export function deleteSession(db: Db, token: string): void {
  db.delete(sessions)
    .where(eq(sessions.id, hashToken(token)))
    .run()
}

/** Removes up to limit sessions that ended; run at sign-in so rows nobody uses again do not pile up. */
export function purgeExpiredSessions(db: Db, now: number, limit = 100): void {
  db.delete(sessions)
    .where(
      inArray(
        sessions.id,
        db
          .select({ id: sessions.id })
          .from(sessions)
          .where(lte(sessions.expiresAt, new Date(now).toISOString()))
          .limit(limit),
      ),
    )
    .run()
}
