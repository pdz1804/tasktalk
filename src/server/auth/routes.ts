import { getConnInfo } from '@hono/node-server/conninfo'
import { createHash } from 'node:crypto'
import { and, eq, gt, ne } from 'drizzle-orm'
import type { Context, MiddlewareHandler } from 'hono'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { deleteCookie, getSignedCookie, setSignedCookie } from 'hono/cookie'
import {
  changePasswordInputSchema,
  deleteAccountInputSchema,
  signInInputSchema,
  signUpInputSchema,
} from '../../shared/auth.ts'
import { AppError, errorBody } from '../../shared/errors.ts'
import type { User } from '../../shared/user.ts'
import type { Config } from '../config.ts'
import { WRITE_TRANSACTION } from '../db/connection.ts'
import { labels, projects, sessions, tasks, users } from '../db/schema.ts'
import { createRateLimiter, type RateLimiter } from '../lib/rate-limit.ts'
import { createInbox } from '../services/projects.ts'
import { parseInput } from '../services/validate.ts'
import type { Database } from '../types.ts'
import { originGuard } from './origin.ts'
import { getDummyHash, hashPassword, verifyPassword } from './password.ts'
import {
  createSession,
  deleteSession,
  findSession,
  purgeExpiredSessions,
  SESSION_LIFETIME_MS,
} from './sessions.ts'
import { hashToken } from './tokens.ts'

export const SESSION_COOKIE = 'tasktalk_session'
export const ATTEMPT_LIMIT = 10
export const ATTEMPT_WINDOW_MS = 15 * 60_000
/** Sign-up and sign-in bodies are a few hundred bytes; anything near this is not a person. */
export const AUTH_BODY_LIMIT_BYTES = 16 * 1024

/** What `requireUser` puts on the context for the routes behind it. */
export interface AuthEnv {
  Variables: { userId: string; sessionId: string }
}

export interface AuthOptions {
  /** Clock in milliseconds, replaced in tests. */
  now?: () => number
}

export interface Auth {
  /** Sign-up, sign-in and sign-out under `/auth` and `GET /me`; mount it at the API root. */
  routes: Hono<AuthEnv>
  /** Answers 401 `UNAUTHENTICATED` without a live session; otherwise sets `userId`. */
  requireUser: MiddlewareHandler<AuthEnv>
  /** The origin check for every request that changes data. */
  originGuard: MiddlewareHandler
}

const UNKNOWN_ADDRESS = 'unknown'
const SESSION_LIST_DOMAIN = 'tasktalk-session-list-v1:'

function publicSessionId(id: string): string {
  return createHash('sha256')
    .update(SESSION_LIST_DOMAIN + id)
    .digest('hex')
}

/**
 * The address of the connection itself. Forwarded headers are ignored on purpose: anyone can send
 * them, so trusting them would let a client choose its own rate-limit key (decision 0003).
 */
function remoteAddress(c: Context): string {
  try {
    return getConnInfo(c).remote.address ?? UNKNOWN_ADDRESS
  } catch {
    return UNKNOWN_ADDRESS
  }
}

async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json()
  } catch {
    throw new AppError('VALIDATION_ERROR', 'Send the details as JSON.')
  }
}

function tooManyAttempts(c: Context, retryAfterMs: number): AppError {
  c.header('Retry-After', String(Math.max(1, Math.ceil(retryAfterMs / 1000))))
  return new AppError('RATE_LIMITED', 'Too many attempts. Try again in a few minutes.')
}

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Error && 'code' in error && error.code === 'SQLITE_CONSTRAINT_UNIQUE'

/**
 * Builds the account routes and the two middlewares other routes need. The database and settings
 * come in as arguments, so a test makes its own with an in-memory database.
 */
export function createAuth(
  database: Database,
  config: Config,
  { now = Date.now }: AuthOptions = {},
): Auth {
  const secret = config.sessionSecret
  const guard = originGuard(config)
  const signInFailures = createRateLimiter({
    limit: ATTEMPT_LIMIT,
    windowMs: ATTEMPT_WINDOW_MS,
    now,
  })
  const signUpAttempts: RateLimiter = createRateLimiter({
    limit: ATTEMPT_LIMIT,
    windowMs: ATTEMPT_WINDOW_MS,
    now,
  })
  const accountAttempts: RateLimiter = createRateLimiter({
    limit: ATTEMPT_LIMIT,
    windowMs: ATTEMPT_WINDOW_MS,
    now,
  })

  const sessionToken = async (c: Context): Promise<string | undefined> =>
    (await getSignedCookie(c, secret, SESSION_COOKIE)) || undefined

  const cookieAttributes = {
    httpOnly: true,
    sameSite: 'Lax',
    secure: config.nodeEnv === 'production',
    path: '/',
  } as const

  const setSessionCookie = (c: Context, token: string) =>
    setSignedCookie(c, SESSION_COOKIE, token, secret, {
      ...cookieAttributes,
      maxAge: SESSION_LIFETIME_MS / 1000,
    })

  const clearSessionCookie = (c: Context) => deleteCookie(c, SESSION_COOKIE, cookieAttributes)

  const requireUser: MiddlewareHandler<AuthEnv> = async (c, next) => {
    const token = await sessionToken(c)
    const session = token ? findSession(database, token, now()) : undefined
    if (!token || !session) {
      throw new AppError('UNAUTHENTICATED', 'Sign in to continue.')
    }
    c.set('userId', session.userId)
    c.set('sessionId', hashToken(token))
    await next()
    // A handler that revokes the current session must be able to clear its cookie without a renewal.
    if (
      session.renewed &&
      !c.error &&
      c.res.status !== 401 &&
      !c.res.headers.getSetCookie().some((cookie) => cookie.startsWith(`${SESSION_COOKIE}=`))
    ) {
      await setSessionCookie(c, token)
    }
  }

  const routes = new Hono<AuthEnv>()
    .use(guard)
    .use(
      '/auth/*',
      bodyLimit({
        maxSize: AUTH_BODY_LIMIT_BYTES,
        onError: (c) => c.json(errorBody('PAYLOAD_TOO_LARGE', 'That request is too large.'), 413),
      }),
    )
    .post('/auth/sign-up', async (c) => {
      const address = remoteAddress(c)
      const attempt = signUpAttempts.hit(address)
      if (!attempt.allowed) throw tooManyAttempts(c, attempt.retryAfterMs)

      const { email, password } = parseInput(signUpInputSchema, await readJson(c))
      const passwordHash = await hashPassword(password)
      const emailTaken = () =>
        new AppError('EMAIL_TAKEN', 'An account with this email already exists.', {
          email: 'This email is already in use.',
        })

      let created: { user: User; token: string }
      try {
        // User, Inbox and session are written together: a failure leaves none of them.
        created = database.transaction((tx) => {
          const existing = tx
            .select({ id: users.id })
            .from(users)
            .where(eq(users.email, email))
            .get()
          if (existing) throw emailTaken()
          const row = tx
            .insert(users)
            .values({ email, passwordHash })
            .returning({ id: users.id })
            .get()
          createInbox(tx, row.id)
          return { user: { id: row.id, email }, token: createSession(tx, row.id, now()) }
        }, WRITE_TRANSACTION)
      } catch (error) {
        throw isUniqueViolation(error) ? emailTaken() : error
      }
      await setSessionCookie(c, created.token)
      return c.json({ user: created.user }, 201)
    })
    .post('/auth/sign-in', async (c) => {
      const { email, password } = parseInput(signInInputSchema, await readJson(c))
      const key = `${email}\n${remoteAddress(c)}`
      // The attempt is counted before the slow hash, not after it: otherwise parallel requests all
      // pass the check while the first ones are still hashing. A success gives the attempt back.
      const attempt = signInFailures.hit(key)
      if (!attempt.allowed) throw tooManyAttempts(c, attempt.retryAfterMs)

      const row = database
        .select({ id: users.id, email: users.email, passwordHash: users.passwordHash })
        .from(users)
        .where(eq(users.email, email))
        .get()
      // An unknown email still pays for one verification, so the two failures look alike in time.
      const valid = await verifyPassword(row?.passwordHash ?? (await getDummyHash()), password)
      if (!row || !valid) throw new AppError('INVALID_CREDENTIALS', 'Incorrect email or password.')
      const token = database.transaction((tx) => {
        // A password change can commit between the verification above and this write. Reading the
        // hash again while holding the write lock prevents that old verification opening a session.
        const current = tx
          .select({ passwordHash: users.passwordHash })
          .from(users)
          .where(eq(users.id, row.id))
          .get()
        if (!current || current.passwordHash !== row.passwordHash) {
          throw new AppError('INVALID_CREDENTIALS', 'Incorrect email or password.')
        }
        purgeExpiredSessions(tx, now())
        return createSession(tx, row.id, now())
      }, WRITE_TRANSACTION)
      signInFailures.reset(key)
      await setSessionCookie(c, token)
      return c.json({ user: { id: row.id, email: row.email } satisfies User })
    })
    .post('/auth/sign-out', async (c) => {
      const token = await sessionToken(c)
      if (token) deleteSession(database, token)
      clearSessionCookie(c)
      return c.body(null, 204)
    })
    .get('/me', requireUser, (c) => {
      const user = database
        .select({ id: users.id, email: users.email })
        .from(users)
        .where(eq(users.id, c.get('userId')))
        .get()
      if (!user) throw new AppError('UNAUTHENTICATED', 'Sign in to continue.')
      return c.json({ user })
    })
    .post('/auth/password', requireUser, async (c) => {
      const userId = c.get('userId')
      const attempt = accountAttempts.hit(userId)
      if (!attempt.allowed) throw tooManyAttempts(c, attempt.retryAfterMs)
      const { currentPassword, newPassword } = parseInput(
        changePasswordInputSchema,
        await readJson(c),
      )
      const current = database
        .select({ passwordHash: users.passwordHash })
        .from(users)
        .where(eq(users.id, userId))
        .get()
      if (!current) throw new AppError('UNAUTHENTICATED', 'Sign in to continue.')
      const valid = await verifyPassword(current.passwordHash, currentPassword)
      const passwordHash = valid ? await hashPassword(newPassword) : undefined
      database.transaction((tx) => {
        const live = tx
          .select({ passwordHash: users.passwordHash })
          .from(users)
          .innerJoin(sessions, eq(sessions.userId, users.id))
          .where(
            and(
              eq(users.id, userId),
              eq(sessions.id, c.get('sessionId')),
              gt(sessions.expiresAt, new Date(now()).toISOString()),
            ),
          )
          .get()
        if (!live) throw new AppError('UNAUTHENTICATED', 'Sign in to continue.')
        if (!passwordHash || live.passwordHash !== current.passwordHash) {
          throw new AppError('INVALID_CREDENTIALS', 'Incorrect password.')
        }
        tx.update(users).set({ passwordHash }).where(eq(users.id, userId)).run()
        tx.delete(sessions)
          .where(and(eq(sessions.userId, userId), ne(sessions.id, c.get('sessionId'))))
          .run()
      }, WRITE_TRANSACTION)
      return c.body(null, 204)
    })
    .post('/auth/account/delete', requireUser, async (c) => {
      const userId = c.get('userId')
      const attempt = accountAttempts.hit(userId)
      if (!attempt.allowed) throw tooManyAttempts(c, attempt.retryAfterMs)
      const { email, currentPassword } = parseInput(deleteAccountInputSchema, await readJson(c))
      const user = database
        .select({ email: users.email, passwordHash: users.passwordHash })
        .from(users)
        .where(eq(users.id, userId))
        .get()
      if (!user) throw new AppError('UNAUTHENTICATED', 'Sign in to continue.')
      if (email !== user.email) {
        throw new AppError('VALIDATION_ERROR', 'The email does not match this account.', {
          email: 'Enter the email address for this account.',
        })
      }
      const valid = await verifyPassword(user.passwordHash, currentPassword)
      database.transaction((tx) => {
        const live = tx
          .select({ email: users.email, passwordHash: users.passwordHash })
          .from(users)
          .innerJoin(sessions, eq(sessions.userId, users.id))
          .where(
            and(
              eq(users.id, userId),
              eq(sessions.id, c.get('sessionId')),
              gt(sessions.expiresAt, new Date(now()).toISOString()),
            ),
          )
          .get()
        if (!live) throw new AppError('UNAUTHENTICATED', 'Sign in to continue.')
        if (!valid || live.email !== user.email || live.passwordHash !== user.passwordHash) {
          throw new AppError('INVALID_CREDENTIALS', 'Incorrect password.')
        }
        tx.delete(tasks).where(eq(tasks.userId, userId)).run()
        tx.delete(labels).where(eq(labels.userId, userId)).run()
        tx.delete(projects).where(eq(projects.userId, userId)).run()
        tx.delete(sessions).where(eq(sessions.userId, userId)).run()
        tx.delete(users).where(eq(users.id, userId)).run()
      }, WRITE_TRANSACTION)
      clearSessionCookie(c)
      return c.body(null, 204)
    })
    .get('/auth/sessions', requireUser, (c) => {
      const userId = c.get('userId')
      const currentId = c.get('sessionId')
      const live = database
        .select({ id: sessions.id, createdAt: sessions.createdAt, renewedAt: sessions.renewedAt })
        .from(sessions)
        .where(
          and(eq(sessions.userId, userId), gt(sessions.expiresAt, new Date(now()).toISOString())),
        )
        .all()
        .sort((a, b) => {
          if (a.id === currentId) return -1
          if (b.id === currentId) return 1
          return b.renewedAt.localeCompare(a.renewedAt)
        })
      return c.json({
        sessions: live.map((session) => ({
          ...session,
          id: publicSessionId(session.id),
          current: session.id === currentId,
        })),
      })
    })
    .delete('/auth/sessions/:id', requireUser, (c) => {
      const userId = c.get('userId')
      const attempt = accountAttempts.hit(userId)
      if (!attempt.allowed) throw tooManyAttempts(c, attempt.retryAfterMs)
      const requested = c.req.param('id')
      const revokedId = database.transaction((tx) => {
        const row = tx
          .select({ id: sessions.id })
          .from(sessions)
          .where(
            and(eq(sessions.userId, userId), gt(sessions.expiresAt, new Date(now()).toISOString())),
          )
          .all()
          .find((session) => publicSessionId(session.id) === requested)
        if (!row) throw new AppError('NOT_FOUND', 'That session was not found.')
        tx.delete(sessions)
          .where(and(eq(sessions.id, row.id), eq(sessions.userId, userId)))
          .run()
        return row.id
      }, WRITE_TRANSACTION)
      if (revokedId === c.get('sessionId')) clearSessionCookie(c)
      return c.body(null, 204)
    })

  return { routes, requireUser, originGuard: guard }
}
