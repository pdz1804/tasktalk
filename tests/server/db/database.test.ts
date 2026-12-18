import { spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import BetterSqlite3 from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { BUSY_TIMEOUT_MS, closeDatabase, openDatabase } from '../../../src/server/db/connection.ts'
import { migrateDatabase } from '../../../src/server/db/migrate.ts'
import * as schema from '../../../src/server/db/schema.ts'
import { projects, tasks, users } from '../../../src/server/db/schema.ts'
import { createTask, listTasks } from '../../../src/server/services/tasks.ts'
import type { Database } from '../../../src/server/types.ts'
import { createTestDatabase, createTestUser } from '../../helpers/db.ts'

const folders: string[] = []
const scratch = () => {
  const folder = mkdtempSync(join(tmpdir(), 'tasktalk-db-'))
  folders.push(folder)
  return folder
}
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

describe('opening the database', () => {
  it('uses write-ahead logging, foreign keys and a 5-second busy timeout', () => {
    const database = openDatabase(join(scratch(), 'app.db'))
    expect(database.$client.pragma('journal_mode', { simple: true })).toBe('wal')
    expect(database.$client.pragma('foreign_keys', { simple: true })).toBe(1)
    expect(database.$client.pragma('busy_timeout', { simple: true })).toBe(BUSY_TIMEOUT_MS)
    expect(BUSY_TIMEOUT_MS).toBe(5000)
    closeDatabase(database)
  })

  it('creates the folder of the file when it is missing', () => {
    const file = join(scratch(), 'a', 'b', 'app.db')
    closeDatabase(openDatabase(file))
    expect(existsSync(file)).toBe(true)
  })

  it('refuses a row that points at a missing parent', () => {
    const database = createTestDatabase()
    expect(() =>
      database.insert(projects).values({ userId: 'nobody', name: 'Ghost' }).run(),
    ).toThrow(/FOREIGN KEY/i)
  })
})

describe('the fold function', () => {
  it('lower-cases every script, which SQLite lower() does not', () => {
    const database = openDatabase(':memory:')
    const fold = (text: string) =>
      database.$client.prepare('select fold(?) as folded').pluck().get(text)
    expect(fold('ĐƯỜNG')).toBe('đường')
    expect(database.$client.prepare("select lower('ĐƯỜNG')").pluck().get()).toBe('ĐƯỜng')
  })

  it('is registered by the search when a connection was opened another way', () => {
    const database = drizzle(new BetterSqlite3(':memory:'), { schema }) as unknown as Database
    migrateDatabase(database)
    const user = createTestUser(database)
    createTask(database, user.id, { title: 'Ăn PHỞ' })
    expect(listTasks(database, user.id, { today: '2026-12-16', q: 'phở' })).toHaveLength(1)
  })
})

describe('migrations', () => {
  it('builds the seven tables on an empty database', () => {
    const database = openDatabase(':memory:')
    migrateDatabase(database)
    const names = database.$client
      .prepare(
        "select name from sqlite_master where type = 'table' and name not like '%drizzle%' and name not like 'sqlite_%'",
      )
      .all()
      .map((row) => (row as { name: string }).name)
      .sort()
    expect(names).toEqual([
      'labels',
      'projects',
      'sessions',
      'subtasks',
      'task_labels',
      'tasks',
      'users',
    ])
  })

  it('upgrades a seeded pre-0001 database without losing task rows', () => {
    const database = openDatabase(':memory:')
    const folder = join(scratch(), 'drizzle')
    cpSync(resolve('drizzle'), folder, { recursive: true })
    const journalPath = join(folder, 'meta', '_journal.json')
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as {
      version: string
      dialect: string
      entries: { idx: number; version: string; when: number; tag: string; breakpoints: boolean }[]
    }
    writeFileSync(journalPath, JSON.stringify({ ...journal, entries: journal.entries.slice(0, 1) }))
    migrate(database, { migrationsFolder: folder })
    database.$client
      .prepare(
        "insert into users (id, email, password_hash, created_at) values ('user-old', 'old@example.com', 'hash', '2026-01-01T00:00:00.000Z')",
      )
      .run()
    database.$client
      .prepare(
        "insert into projects (id, user_id, name, is_inbox, created_at) values ('inbox-old', 'user-old', 'Inbox', 1, '2026-01-01T00:00:00.000Z')",
      )
      .run()
    database.$client
      .prepare(
        "insert into tasks (id, user_id, project_id, title, priority, status, created_at, updated_at) values ('task-old', 'user-old', 'inbox-old', 'Keep me', 'medium', 'open', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')",
      )
      .run()
    migrateDatabase(database)
    const migrated = database
      .select({ recurrence: tasks.recurrence, recurrenceAdvanced: tasks.recurrenceAdvanced })
      .from(tasks)
      .where(eq(tasks.id, 'task-old'))
      .get()
    expect(migrated).toEqual({ recurrence: null, recurrenceAdvanced: false })
    expect(
      database
        .select()
        .from(tasks)
        .all()
        .map(({ id, title }) => [id, title]),
    ).toEqual([['task-old', 'Keep me']])
  })

  it('can run twice: the second run changes nothing', () => {
    const database = createTestDatabase()
    expect(() => migrateDatabase(database)).not.toThrow()
  })

  it('match the schema: drizzle-kit has nothing left to generate', () => {
    // Runs on a copy, so a drift never writes into the repo.
    const folder = scratch()
    cpSync(resolve('drizzle'), join(folder, 'drizzle'), { recursive: true })
    const config = join(folder, 'drizzle.config.mjs')
    writeFileSync(
      config,
      `export default ${JSON.stringify({
        dialect: 'sqlite',
        schema: resolve('src/server/db/schema.ts').replaceAll('\\', '/'),
        out: './drizzle',
      })}`,
    )
    const manifest = resolve('node_modules', 'drizzle-kit', 'package.json')
    const bin = (JSON.parse(readFileSync(manifest, 'utf8')) as { bin: Record<string, string> }).bin[
      'drizzle-kit'
    ]
    const run = spawnSync(
      process.execPath,
      [join(dirname(manifest), bin as string), 'generate', '--config', config, '--name', 'drift'],
      { encoding: 'utf8', cwd: folder },
    )
    const output = `${run.stdout}${run.stderr}`
    expect(run.status, output).toBe(0)
    expect(output).toContain('No schema changes')
    expect(readdirSync(join(folder, 'drizzle')).sort()).toEqual(
      readdirSync(resolve('drizzle')).sort(),
    )
  }, 60_000)
})

describe('what the database enforces by itself', () => {
  it('keeps exactly one Inbox per person', () => {
    const database = createTestDatabase()
    const user = createTestUser(database)
    expect(() =>
      database.insert(projects).values({ userId: user.id, name: 'Another', isInbox: true }).run(),
    ).toThrow(/UNIQUE/i)
  })

  it('refuses a project name that differs only in letter case', () => {
    const database = createTestDatabase()
    const user = createTestUser(database)
    database.insert(projects).values({ userId: user.id, name: 'Home' }).run()
    expect(() => database.insert(projects).values({ userId: user.id, name: 'HOME' }).run()).toThrow(
      /UNIQUE/i,
    )
  })

  it('refuses an email used twice', () => {
    const database = createTestDatabase()
    createTestUser(database, 'one@example.com')
    expect(() =>
      database.insert(users).values({ email: 'one@example.com', passwordHash: 'x' }).run(),
    ).toThrow(/UNIQUE/i)
  })

  it('refuses a done task without a completion time, and an open one with it', () => {
    const database = createTestDatabase()
    const user = createTestUser(database)
    const base = { userId: user.id, projectId: user.inboxId, title: 'Task' }
    expect(() =>
      database
        .insert(tasks)
        .values({ ...base, status: 'done' })
        .run(),
    ).toThrow(/CHECK/i)
    expect(() =>
      database
        .insert(tasks)
        .values({ ...base, completedAt: new Date().toISOString() })
        .run(),
    ).toThrow(/CHECK/i)
  })

  it('removes everything of a person with the person', () => {
    const database = createTestDatabase()
    const user = createTestUser(database)
    database.insert(tasks).values({ userId: user.id, projectId: user.inboxId, title: 'Task' }).run()
    database.delete(users).run()
    expect(database.select().from(tasks).all()).toEqual([])
    expect(database.select().from(projects).all()).toEqual([])
  })
})
