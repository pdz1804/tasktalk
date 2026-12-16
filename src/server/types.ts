import type BetterSqlite3 from 'better-sqlite3'
import type { ExtractTablesWithRelations } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import type { BaseSQLiteDatabase, SQLiteTransaction } from 'drizzle-orm/sqlite-core'
import type * as schema from './db/schema.ts'

type Schema = typeof schema

/** The open database; every service takes it as its first argument. */
export type Database = BetterSQLite3Database<Schema> & { $client: BetterSqlite3.Database }

/** What `database.transaction` hands to its callback. */
export type Transaction = SQLiteTransaction<
  'sync',
  BetterSqlite3.RunResult,
  Schema,
  ExtractTablesWithRelations<Schema>
>

/**
 * Either one, seen only as something rows can be read and written through. A function that must
 * start its own transaction asks for `Database`; one that may run inside a transaction asks for `Db`.
 */
export type Db = BaseSQLiteDatabase<'sync', BetterSqlite3.RunResult, Schema>
