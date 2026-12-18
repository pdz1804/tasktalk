import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { eq } from 'drizzle-orm'
import { hashPassword } from '../src/server/auth/password.ts'
import { loadConfig } from '../src/server/config.ts'
import { WRITE_TRANSACTION, openDatabase } from '../src/server/db/connection.ts'
import { migrateDatabase } from '../src/server/db/migrate.ts'
import { sessions, users } from '../src/server/db/schema.ts'
import type { Database } from '../src/server/types.ts'

export async function resetPassword(database: Database, email: string): Promise<string> {
  const normalized = email.trim().toLowerCase()
  const password = randomBytes(18).toString('base64url')
  const passwordHash = await hashPassword(password)
  database.transaction((tx) => {
    const user = tx.select({ id: users.id }).from(users).where(eq(users.email, normalized)).get()
    if (!user) throw new Error('No account exists for that email address.')
    tx.update(users).set({ passwordHash }).where(eq(users.id, user.id)).run()
    tx.delete(sessions).where(eq(sessions.userId, user.id)).run()
  }, WRITE_TRANSACTION)
  return password
}

function argument(name: string): string {
  const index = process.argv.indexOf(name)
  const value = index >= 0 ? process.argv[index + 1] : undefined
  if (!value) throw new Error(`Usage: npm run user:reset-password -- --email <e>`)
  return value
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if (existsSync('.env')) process.loadEnvFile?.('.env')
    const config = loadConfig()
    const database = openDatabase(config.databasePath)
    migrateDatabase(database)
    const password = await resetPassword(database, argument('--email'))
    console.log(password)
    database.$client.close()
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Unable to reset password.')
    process.exitCode = 1
  }
}
