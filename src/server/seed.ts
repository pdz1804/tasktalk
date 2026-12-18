import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { hash } from '@node-rs/argon2'
import { eq } from 'drizzle-orm'
import { addDays, localDate } from '../shared/dates.ts'
import type { Priority } from '../shared/tasks.ts'
import { DEFAULT_DATABASE_PATH } from './config.ts'
import { closeDatabase, openDatabase, WRITE_TRANSACTION } from './db/connection.ts'
import { migrateDatabase } from './db/migrate.ts'
import { users } from './db/schema.ts'
import { createInbox, createProject } from './services/projects.ts'
import { completeTask, createSubtask, createTask } from './services/tasks.ts'
import type { Database } from './types.ts'

// Everything here is made up. The address is on a reserved example domain, so it can never belong
// to a real person.
export const DEMO_EMAIL = 'sam.demo@example.com'
export const DEMO_PASSWORD = 'tasktalk-demo-pass'

interface DemoTask {
  title: string
  /** Project name; `Inbox` for the Inbox. */
  project: string
  /** Days from today; `null` for no due date. */
  due: number | null
  priority: Priority
  labels?: string[]
  notes?: string
  done?: boolean
}

const projectNames = ['Home', 'Garden club', 'Trip to the coast']

const demoTasks: DemoTask[] = [
  {
    title: 'Buy oat milk and bread',
    project: 'Inbox',
    due: 0,
    priority: 'medium',
    labels: ['errand'],
  },
  {
    title: 'Call the plumber about the tap',
    project: 'Inbox',
    due: -2,
    priority: 'high',
    labels: ['phone'],
  },
  { title: 'Read the chapter on gardening soil', project: 'Inbox', due: null, priority: 'low' },
  {
    title: 'Renew the library card',
    project: 'Inbox',
    due: 3,
    priority: 'low',
    labels: ['errand', 'quick'],
  },
  {
    title: 'Water the balcony herbs',
    project: 'Home',
    due: 0,
    priority: 'medium',
    labels: ['quick'],
  },
  {
    title: 'Pay the electricity bill',
    project: 'Home',
    due: -1,
    priority: 'urgent',
    labels: ['money'],
  },
  {
    title: 'Sort the winter clothes',
    project: 'Home',
    due: 5,
    priority: 'low',
    notes: 'Keep two coats, donate the rest.',
  },
  {
    title: 'Fix the squeaky door hinge',
    project: 'Home',
    due: 9,
    priority: 'medium',
    labels: ['quick'],
  },
  {
    title: 'Order a new vacuum filter',
    project: 'Home',
    due: 1,
    priority: 'medium',
    labels: ['errand', 'money'],
  },
  { title: 'Wash the curtains', project: 'Home', due: null, priority: 'low', done: true },
  {
    title: 'Plan the spring seed swap',
    project: 'Garden club',
    due: 4,
    priority: 'high',
    labels: ['planning'],
  },
  {
    title: 'Email the club about the new meeting day',
    project: 'Garden club',
    due: 0,
    priority: 'high',
    labels: ['phone'],
  },
  { title: 'Print the plant label templates', project: 'Garden club', due: 12, priority: 'low' },
  {
    title: 'Collect membership fees',
    project: 'Garden club',
    due: -4,
    priority: 'medium',
    labels: ['money'],
    done: true,
  },
  {
    title: 'Book the seaside guesthouse',
    project: 'Trip to the coast',
    due: 2,
    priority: 'urgent',
    labels: ['planning', 'money'],
  },
  {
    title: 'Check the train timetable',
    project: 'Trip to the coast',
    due: 6,
    priority: 'medium',
    labels: ['planning'],
  },
  {
    title: 'Pack the walking shoes',
    project: 'Trip to the coast',
    due: 13,
    priority: 'low',
    labels: ['quick'],
  },
  {
    title: 'Make a list of picnic snacks',
    project: 'Trip to the coast',
    due: 10,
    priority: 'low',
    notes: 'Fruit, crackers, something sweet.',
  },
  {
    title: 'Download an offline map of the town',
    project: 'Trip to the coast',
    due: null,
    priority: 'medium',
  },
  {
    title: 'Return the borrowed suitcase',
    project: 'Trip to the coast',
    due: -3,
    priority: 'medium',
    labels: ['errand'],
    done: true,
  },
]

export interface SeedResult {
  /** False when the demo account was already there and nothing was added. */
  created: boolean
  email: string
  password: string
}

/** Adds the demo account with its projects, labels and tasks, unless it exists already. */
export async function seedDemoData(
  database: Database,
  today: string = localDate(),
): Promise<SeedResult> {
  const result = { email: DEMO_EMAIL, password: DEMO_PASSWORD }
  const existing = database
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, DEMO_EMAIL))
    .get()
  if (existing) return { created: false, ...result }

  const passwordHash = await hash(DEMO_PASSWORD)
  const userId = database.transaction((tx) => {
    const row = tx
      .insert(users)
      .values({ email: DEMO_EMAIL, passwordHash })
      .returning({ id: users.id })
      .get()
    createInbox(tx, row.id)
    return row.id
  }, WRITE_TRANSACTION)

  try {
    const projectIds = new Map<string, string>()
    for (const name of projectNames)
      projectIds.set(name, createProject(database, userId, { name }).id)
    for (const demo of demoTasks) {
      const task = createTask(database, userId, {
        title: demo.title,
        notes: demo.notes,
        dueDate: demo.due === null ? null : addDays(today, demo.due),
        priority: demo.priority,
        projectId: projectIds.get(demo.project),
        labels: demo.labels,
      })
      if (demo.done) completeTask(database, userId, task.id)
    }
    const recurring = createTask(database, userId, {
      title: 'Review weekly priorities',
      dueDate: today,
      recurrence: { kind: 'weekly', weekdays: [1] },
    })
    createSubtask(database, userId, recurring.id, { title: 'Check the calendar' })
  } catch (error) {
    // Leave nothing half-made behind, or the next run would take the half for the whole.
    database.delete(users).where(eq(users.id, userId)).run()
    throw error
  }
  return { created: true, ...result }
}

/** Raised when the seed is asked to run where it must not. */
export class SeedRefusedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SeedRefusedError'
  }
}

/** The command behind `npm run db:seed`. Returns the lines to show. */
export async function runSeed(
  env: Record<string, string | undefined> = process.env,
): Promise<string[]> {
  if (env.NODE_ENV === 'production') {
    throw new SeedRefusedError(
      'db:seed makes made-up data and refuses to run when NODE_ENV is production.',
    )
  }
  const databasePath = env.DATABASE_PATH?.trim() || DEFAULT_DATABASE_PATH
  const database = openDatabase(databasePath)
  try {
    migrateDatabase(database)
    const result = await seedDemoData(database)
    if (!result.created) {
      return [
        `The demo account ${result.email} already exists in ${databasePath}; nothing was added.`,
      ]
    }
    return [
      `Added the demo account to ${databasePath}.`,
      `  email:    ${result.email}`,
      `  password: ${result.password}`,
    ]
  } finally {
    closeDatabase(database)
  }
}

const isMain =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  if (existsSync('.env')) process.loadEnvFile('.env')
  try {
    for (const line of await runSeed()) console.log(line)
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }
}
