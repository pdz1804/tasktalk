import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { verify } from '@node-rs/argon2'
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { closeDatabase, openDatabase } from '../../../src/server/db/connection.ts'
import { migrateDatabase } from '../../../src/server/db/migrate.ts'
import { labels, projects, subtasks, tasks, users } from '../../../src/server/db/schema.ts'
import {
  DEMO_EMAIL,
  DEMO_PASSWORD,
  SeedRefusedError,
  runSeed,
  seedDemoData,
} from '../../../src/server/seed.ts'
import { listTasks } from '../../../src/server/services/tasks.ts'
import { createTestDatabase } from '../../helpers/db.ts'

const folders: string[] = []
const scratch = () => {
  const folder = mkdtempSync(join(tmpdir(), 'tasktalk-seed-'))
  folders.push(folder)
  return folder
}
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

const today = '2026-12-16'

describe('the demo data', () => {
  it('is one made-up account with 3 projects, about 20 tasks and several labels', async () => {
    const db = createTestDatabase()
    const result = await seedDemoData(db, today)
    expect(result).toEqual({ created: true, email: DEMO_EMAIL, password: DEMO_PASSWORD })
    expect(DEMO_EMAIL).toMatch(/@example\.com$/)

    const account = db.select().from(users).all()
    expect(account).toHaveLength(1)
    expect(await verify(account[0]?.passwordHash ?? '', DEMO_PASSWORD)).toBe(true)

    const named = db.select().from(projects).where(eq(projects.isInbox, false)).all()
    expect(named).toHaveLength(3)
    expect(db.select().from(projects).all()).toHaveLength(4)
    const all = listTasks(db, account[0]?.id ?? '', { today, status: 'all' })
    expect(all.length).toBeGreaterThanOrEqual(18)
    expect(all.length).toBeLessThanOrEqual(22)
    expect(db.select().from(labels).all().length).toBeGreaterThanOrEqual(4)
    expect(all.some((task) => task.status === 'done')).toBe(true)
    expect(all.some((task) => task.recurrence?.kind === 'weekly')).toBe(true)
    expect(db.select().from(subtasks).all()).toHaveLength(1)
  })

  it('has something due before, on and after the given day, so every view shows tasks', async () => {
    const db = createTestDatabase()
    await seedDemoData(db, today)
    const id = db.select().from(users).get()?.id ?? ''
    expect(listTasks(db, id, { today, view: 'today' }).length).toBeGreaterThan(0)
    expect(listTasks(db, id, { today, view: 'upcoming' }).length).toBeGreaterThan(0)
    expect(listTasks(db, id, { today, view: 'inbox' }).length).toBeGreaterThan(0)
    expect(listTasks(db, id, { today, view: 'today' }).some((t) => (t.dueDate ?? '') < today)).toBe(
      true,
    )
  })

  it('adds nothing the second time', async () => {
    const db = createTestDatabase()
    await seedDemoData(db, today)
    const counts = () =>
      [users, projects, tasks, labels].map((table) => db.select().from(table).all().length)
    const before = counts()
    expect(await seedDemoData(db, today)).toMatchObject({ created: false })
    expect(counts()).toEqual(before)
  })

  it('removes the account with everything under it', async () => {
    const db = createTestDatabase()
    await seedDemoData(db, today)
    db.delete(users).run()
    expect(
      [projects, tasks, labels, subtasks].map((table) => db.select().from(table).all().length),
    ).toEqual([0, 0, 0, 0])
  })
})

describe('the seed command', () => {
  it('refuses when NODE_ENV is production and makes no file', async () => {
    const file = join(scratch(), 'app.db')
    await expect(runSeed({ NODE_ENV: 'production', DATABASE_PATH: file })).rejects.toBeInstanceOf(
      SeedRefusedError,
    )
    expect(existsSync(file)).toBe(false)
  })

  it('seeds a file database once and says so the second time', async () => {
    const file = join(scratch(), 'data', 'app.db')
    const first = await runSeed({ DATABASE_PATH: file })
    expect(first.join('\n')).toContain(DEMO_EMAIL)
    expect(first.join('\n')).toContain(DEMO_PASSWORD)
    const second = await runSeed({ DATABASE_PATH: file })
    expect(second.join('\n')).toContain('nothing was added')
    const db = openDatabase(file)
    migrateDatabase(db)
    expect(db.select().from(users).all()).toHaveLength(1)
    closeDatabase(db)
  })

  it('runs as the real script: exit 1 in production, exit 0 and a password otherwise', () => {
    const file = join(scratch(), 'app.db')
    const run = (env: Record<string, string>) =>
      spawnSync(process.execPath, ['--import', 'tsx', resolve('src/server/seed.ts')], {
        env: { ...process.env, DATABASE_PATH: file, ...env },
        encoding: 'utf8',
      })
    const refused = run({ NODE_ENV: 'production' })
    expect(refused.status).toBe(1)
    expect(refused.stderr).toContain('production')
    expect(existsSync(file)).toBe(false)

    const ok = run({ NODE_ENV: 'development' })
    expect(ok.status).toBe(0)
    expect(ok.stdout).toContain(DEMO_PASSWORD)
    const again = run({ NODE_ENV: 'development' })
    expect(again.status).toBe(0)
    expect(again.stdout).toContain('nothing was added')
  }, 60_000)
})
