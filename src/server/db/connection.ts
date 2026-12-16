// Open every database through `openDatabase`. It registers the SQL function `fold` (lower-case for
// every script) that search and the label view use; `listTasks` registers it again when it is
// missing, so a connection opened another way still works.
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import BetterSqlite3 from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import type { SQLiteTransactionConfig } from 'drizzle-orm/sqlite-core'
import type { Database } from '../types.ts'
import * as schema from './schema.ts'

export const BUSY_TIMEOUT_MS = 5000
export const IN_MEMORY = ':memory:'

/**
 * Pass this to every transaction that writes. It takes the write lock at the start, where the busy
 * timeout waits for another process. A default (deferred) transaction that reads first and writes
 * later fails at once with "database is locked" instead, without waiting.
 */
export const WRITE_TRANSACTION: SQLiteTransactionConfig = { behavior: 'immediate' }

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
  registerFold(sqlite)
  return drizzle(sqlite, { schema })
}

/** SQLite folds the case of ASCII letters only; `fold` folds every script, for search. */
export function registerFold(sqlite: BetterSqlite3.Database): void {
  sqlite.function('fold', { deterministic: true }, (text) =>
    typeof text === 'string' ? text.toLowerCase() : text,
  )
}

/** Closes the connection behind a database from `openDatabase`. */
export function closeDatabase(database: Database): void {
  database.$client.close()
}
