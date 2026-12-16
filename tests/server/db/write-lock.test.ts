import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDatabase, openDatabase } from '../../../src/server/db/connection.ts'
import { migrateDatabase } from '../../../src/server/db/migrate.ts'
import { users } from '../../../src/server/db/schema.ts'
import { createLabel } from '../../../src/server/services/labels.ts'
import {
  createProject,
  deleteProject,
  renameProject,
} from '../../../src/server/services/projects.ts'
import {
  completeTask,
  createTask,
  reopenTask,
  updateTask,
} from '../../../src/server/services/tasks.ts'
import type { Database } from '../../../src/server/types.ts'
import { createHarness, signUp } from '../auth/harness.ts'
import { createTestUser, type TestUser } from '../../helpers/db.ts'

// Takes the write lock, writes, says so, and commits a while later.
const OTHER_WRITER = `
const Database = require('better-sqlite3')
const [file, holdMs] = process.argv.slice(1)
const db = new Database(file)
db.exec('begin immediate')
db.prepare("insert into users (id, email, password_hash, created_at) values ('other', 'other@example.com', 'x', '2026-01-01')").run()
process.stdout.write('locked')
setTimeout(() => { db.exec('commit'); db.close() }, Number(holdMs))
`

let folder: string
let file: string
let db: Database
let user: TestUser
let writer: ChildProcess | undefined

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'tasktalk-lock-'))
  file = join(folder, 'app.db')
  db = openDatabase(file)
  migrateDatabase(db)
  user = createTestUser(db)
})

afterEach(async () => {
  if (writer && writer.exitCode === null) await once(writer, 'exit')
  writer = undefined
  closeDatabase(db)
  rmSync(folder, { recursive: true, force: true })
})

/** Resolves once another process holds the write lock, which it gives up after `holdMs`. */
async function anotherProcessWrites(holdMs: number): Promise<void> {
  const child = spawn(process.execPath, ['-e', OTHER_WRITER, file, String(holdMs)], {
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  writer = child
  await once(child.stdout, 'data')
}

const otherRowWritten = () =>
  db
    .select({ id: users.id })
    .from(users)
    .all()
    .some((row) => row.id === 'other')

const task = () => createTask(db, user.id, { title: 'Water the herbs' }).id
const project = () => createProject(db, user.id, { name: 'Home' }).id

// Each entry prepares its rows first and returns the write to run while the file is locked.
const writes: [string, () => () => unknown][] = [
  ['createLabel', () => () => createLabel(db, user.id, { name: 'errand' })],
  ['createProject', () => project],
  [
    'renameProject',
    () => {
      const id = project()
      return () => renameProject(db, user.id, id, { name: 'Garden' })
    },
  ],
  [
    'deleteProject',
    () => {
      const id = project()
      return () => deleteProject(db, user.id, id)
    },
  ],
  ['createTask', () => task],
  [
    'updateTask',
    () => {
      const id = task()
      return () => updateTask(db, user.id, id, { title: 'Feed the herbs' })
    },
  ],
  [
    'completeTask',
    () => {
      const id = task()
      return () => completeTask(db, user.id, id)
    },
  ],
  [
    'reopenTask',
    () => {
      const id = task()
      completeTask(db, user.id, id)
      return () => reopenTask(db, user.id, id)
    },
  ],
]

describe('a write while another process holds the write lock', () => {
  it.each(writes)('%s waits for the lock and then succeeds', async (_name, prepare) => {
    const write = prepare()
    await anotherProcessWrites(500)
    expect(write).not.toThrow()
    expect(otherRowWritten()).toBe(true)
  })

  it('sign-up waits for the lock and then succeeds', async () => {
    const harness = createHarness({ database: db })
    // Longer than above: the password is hashed before the transaction starts.
    await anotherProcessWrites(2000)
    const { res } = await signUp(harness, 'new@example.com')
    expect(res.status).toBe(201)
    expect(otherRowWritten()).toBe(true)
  })
})
