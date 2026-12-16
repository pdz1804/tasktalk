import { fileURLToPath } from 'node:url'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import type { Database } from '../types.ts'

const migrationsFolder = fileURLToPath(new URL('../../../drizzle', import.meta.url))

/**
 * Applies every migration not yet applied, in one transaction. A failure throws and leaves the file
 * as it was, so the server refuses to start rather than run on a half-built schema.
 */
export function migrateDatabase(database: Database): void {
  migrate(database, { migrationsFolder })
}
