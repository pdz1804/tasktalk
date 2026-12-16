import { getConnInfo } from '@hono/node-server/conninfo'
import { eq } from 'drizzle-orm'
import type { Context, MiddlewareHandler } from 'hono'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { deleteCookie, getSignedCookie, setSignedCookie } from 'hono/cookie'
import { signInInputSchema, signUpInputSchema } from '../../shared/auth.ts'
import { AppError, errorBody } from '../../shared/errors.ts'
import type { User } from '../../shared/user.ts'
import type { Config } from '../config.ts'
import { WRITE_TRANSACTION } from '../db/connection.ts'
import { users } from '../db/schema.ts'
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

export const SESSION_COOKIE = 'tasktalk_session'
export const ATTEMPT_LIMIT = 10
export const ATTEMPT_WINDOW_MS = 15 * 60_000
/** Sign-up and sign-in bodies are a few hundred bytes; anything near this is not a person. */
export const AUTH_BODY_LIMIT_BYTES = 16 * 1024

/** What `requireUser` puts on the context for the routes behind it. */
export interface AuthEnv {
  Variables: { userId: string }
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

  const sessionToken = async (c: Context): Promise<string | undefined> =>
    (await getSignedCookie(c, secret, SESSION_COOKIE)) || undefined

  const setSessionCookie = (c: Context, token: string) =>
    setSignedCookie(c, SESSION_COOKIE, token, secret, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: config.nodeEnv === 'production',
      path: '/',
      maxAge: SESSION_LIFETIME_MS / 1000,
    })

  const requireUser: MiddlewareHandler<AuthEnv> = async (c, next) => {
    const token = await sessionToken(c)
    const session = token ? findSession(database, token, now()) : undefined
    if (!token || !session) {
      throw new AppError('UNAUTHENTICATED', 'Sign in to continue.')
    }
    // The browser's own copy of the cookie lasts 30 days from when it was set, so it slides too.
    if (session.renewed) await setSessionCookie(c, token)
    c.set('userId', session.userId)
    await next()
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
      signInFailures.reset(key)
      purgeExpiredSessions(database, now())
      await setSessionCookie(c, createSession(database, row.id, now()))
      return c.json({ user: { id: row.id, email: row.email } satisfies User })
    })
    .post('/auth/sign-out', async (c) => {
      const token = await sessionToken(c)
      if (token) deleteSession(database, token)
      deleteCookie(c, SESSION_COOKIE, { path: '/' })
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

  return { routes, requireUser, originGuard: guard }
}
