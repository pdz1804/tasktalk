import { randomUUID } from 'node:crypto'
import { expect } from 'vitest'
import { closeDatabase, openDatabase } from '../../src/server/db/connection.ts'
import { migrateDatabase } from '../../src/server/db/migrate.ts'
import { labels, projects, taskLabels, tasks, users } from '../../src/server/db/schema.ts'
import { createInbox } from '../../src/server/services/projects.ts'
import { AppError, type ErrorCode } from '../../src/shared/errors.ts'
import type { Database } from '../../src/server/types.ts'

/** A new in-memory database with every migration applied. */
export function createTestDatabase(): Database {
  const database = openDatabase(':memory:')
  migrateDatabase(database)
  return database
}

export { closeDatabase }

export interface TestUser {
  id: string
  email: string
  inboxId: string
}

/**
 * Writes a person and their Inbox, as sign-up does, without hashing a real password. Every call
 * makes a new address unless one is given.
 */
export function createTestUser(database: Database, email?: string): TestUser {
  const address = email ?? `user-${randomUUID().slice(0, 8)}@example.com`
  return database.transaction((tx) => {
    const row = tx
      .insert(users)
      .values({ email: address, passwordHash: 'not-a-real-hash' })
      .returning({ id: users.id })
      .get()
    return { id: row.id, email: address, inboxId: createInbox(tx, row.id) }
  })
}

/** Every row of the tables the services write, to prove that a refusal changed nothing. */
export function snapshot(database: Database) {
  return {
    projects: database.select().from(projects).all(),
    tasks: database.select().from(tasks).all(),
    labels: database.select().from(labels).all(),
    taskLabels: database.select().from(taskLabels).all(),
  }
}

/** Runs `action`, expects an `AppError` with `code`, and expects that no row changed. */
export function expectRefused(
  database: Database,
  code: ErrorCode,
  action: () => unknown,
): AppError {
  const before = snapshot(database)
  let caught: unknown
  try {
    action()
  } catch (error) {
    caught = error
  }
  expect(caught).toBeInstanceOf(AppError)
  expect((caught as AppError).code).toBe(code)
  expect(snapshot(database)).toEqual(before)
  return caught as AppError
}
