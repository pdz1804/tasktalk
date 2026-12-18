import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { eq } from 'drizzle-orm'
import { hashPassword } from '../src/server/auth/password.ts'
import { DEFAULT_DATABASE_PATH } from '../src/server/config.ts'
import { WRITE_TRANSACTION, closeDatabase, openDatabase } from '../src/server/db/connection.ts'
import { migrateDatabase } from '../src/server/db/migrate.ts'
import { sessions, users } from '../src/server/db/schema.ts'
import type { Database } from '../src/server/types.ts'
import { signInInputSchema } from '../src/shared/auth.ts'

class ResetPasswordError extends Error {}

export async function resetPassword(database: Database, email: string) {
  const normalized = email.trim().toLowerCase()
  const password = randomBytes(18).toString('base64url')
  const passwordHash = await hashPassword(password)
  const audit = database.transaction((tx) => {
    const user = tx.select({ id: users.id }).from(users).where(eq(users.email, normalized)).get()
    if (!user) throw new ResetPasswordError('No account exists for that email address.')
    tx.update(users).set({ passwordHash }).where(eq(users.id, user.id)).run()
    const revoked = tx.delete(sessions).where(eq(sessions.userId, user.id)).run()
    return {
      userId: user.id,
      email: normalized,
      timestamp: new Date().toISOString(),
      sessionsRevoked: revoked.changes,
    }
  }, WRITE_TRANSACTION)
  return { password, audit }
}

function emailArgument(args: string[]): string {
  const [flag, value] = args
  const email = signInInputSchema.shape.email.safeParse(value)
  if (args.length !== 2 || flag !== '--email' || value?.trim().startsWith('-') || !email.success) {
    throw new ResetPasswordError('Usage: npm run user:reset-password -- --email <e>')
  }
  return email.data
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const email = emailArgument(process.argv.slice(2))
    if (existsSync('.env')) process.loadEnvFile?.('.env')
    const database = openDatabase(process.env.DATABASE_PATH?.trim() || DEFAULT_DATABASE_PATH)
    try {
      migrateDatabase(database)
      const { password, audit } = await resetPassword(database, email)
      console.log(password)
      console.error(JSON.stringify(audit))
    } finally {
      closeDatabase(database)
    }
  } catch (error) {
    console.error(error instanceof ResetPasswordError ? error.message : 'Unable to reset password.')
    process.exitCode = 1
  }
}
