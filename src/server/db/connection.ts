import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import BetterSqlite3 from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import type { Database } from '../types.ts'
import * as schema from './schema.ts'

export const BUSY_TIMEOUT_MS = 5000
export const IN_MEMORY = ':memory:'

/**
 * Opens (and creates) the SQLite file with write-ahead logging, foreign keys on and a 5-second wait
 * for a locked file. `:memory:` gives a private database for a test.
 */
export function openDatabase(path: string): Database {
  if (path !== IN_MEMORY) mkdirSync(dirname(resolve(path)), { recursive: true })
  const sqlite = new BetterSqlite3(path, { timeout: BUSY_TIMEOUT_MS })
  sqlite.pragma('journal_mode = WAL')
  sqlite.pragma('foreign_keys = ON')
  sqlite.pragma(`busy_timeout = ${BUSY_TIMEOUT_MS}`)
  // SQLite folds the case of ASCII letters only; this folds every script, for search.
  sqlite.function('fold', { deterministic: true }, (text) =>
    typeof text === 'string' ? text.toLowerCase() : text,
  )
  return drizzle(sqlite, { schema })
}

/** Closes the connection behind a database from `openDatabase`. */
export function closeDatabase(database: Database): void {
  database.$client.close()
}
