import { and, asc, count, eq, sql } from 'drizzle-orm'
import { AppError } from '../../shared/errors.ts'
import { limits } from '../../shared/limits.ts'
import {
  createProjectInputSchema,
  renameProjectInputSchema,
  type CreateProjectInput,
  type Project,
  type RenameProjectInput,
} from '../../shared/projects.ts'
import { WRITE_TRANSACTION } from '../db/connection.ts'
import { projects, tasks } from '../db/schema.ts'
import type { Database, Db } from '../types.ts'
import { notFound, now, parseInput } from './validate.ts'

export const INBOX_NAME = 'Inbox'

type ProjectRow = typeof projects.$inferSelect

const toProject = (row: ProjectRow, openCount: number): Project => ({
  id: row.id,
  name: row.name,
  isInbox: row.isInbox,
  createdAt: row.createdAt,
  openCount,
})

/**
 * Creates the Inbox of a new person and returns its id. The auth service calls it with the
 * transaction that inserts the user, so an account never exists without its Inbox.
 */
export function createInbox(db: Db, userId: string): string {
  const row = db
    .insert(projects)
    .values({ userId, name: INBOX_NAME, isInbox: true })
    .returning({ id: projects.id })
    .get()
  return row.id
}

/** The id of this person's Inbox. */
export function getInboxId(db: Db, userId: string): string {
  const row = db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.userId, userId), eq(projects.isInbox, true)))
    .get()
  if (!row) throw new AppError('INTERNAL', 'This account has no Inbox.')
  return row.id
}

/** The project when it is this person's, else `NOT_FOUND`: a foreign id looks like a missing one. */
export function requireProject(db: Db, userId: string, projectId: string): ProjectRow {
  const row = db
    .select()
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.userId, userId)))
    .get()
  if (!row) throw notFound('project')
  return row
}

/** The Inbox first, then the others by name, each with its number of open tasks. */
export function listProjects(db: Database, userId: string): Project[] {
  const rows = db
    .select({ project: projects, openCount: count(tasks.id) })
    .from(projects)
    .leftJoin(tasks, and(eq(tasks.projectId, projects.id), eq(tasks.status, 'open')))
    .where(eq(projects.userId, userId))
    .groupBy(projects.id)
    .orderBy(sql`${projects.isInbox} desc`, sql`${projects.name} collate nocase`, asc(projects.id))
    .all()
  return rows.map((row) => toProject(row.project, row.openCount))
}

export function getProject(db: Db, userId: string, projectId: string): Project {
  const row = requireProject(db, userId, projectId)
  const open = db
    .select({ value: count() })
    .from(tasks)
    .where(and(eq(tasks.projectId, row.id), eq(tasks.status, 'open')))
    .get()
  return toProject(row, open?.value ?? 0)
}

function assertNameFree(db: Db, userId: string, name: string, exceptId?: string): void {
  const taken = db
    .select({ id: projects.id, name: projects.name })
    .from(projects)
    .where(eq(projects.userId, userId))
    .all()
    .some((row) => row.id !== exceptId && row.name.toLowerCase() === name.toLowerCase())
  if (taken)
    throw new AppError('CONFLICT', 'You already have a project with that name.', {
      name: 'This name is already used.',
    })
}

export function createProject(db: Database, userId: string, input: CreateProjectInput): Project {
  const { name } = parseInput(createProjectInputSchema, input)
  return db.transaction((tx) => {
    const existing = tx
      .select({ value: count() })
      .from(projects)
      .where(and(eq(projects.userId, userId), eq(projects.isInbox, false)))
      .get()
    if ((existing?.value ?? 0) >= limits.projectsPerUser) {
      throw new AppError(
        'LIMIT_REACHED',
        `You can have at most ${limits.projectsPerUser} projects.`,
      )
    }
    assertNameFree(tx, userId, name)
    const row = tx.insert(projects).values({ userId, name }).returning().get()
    return toProject(row, 0)
  }, WRITE_TRANSACTION)
}

export function renameProject(
  db: Database,
  userId: string,
  projectId: string,
  input: RenameProjectInput,
): Project {
  const { name } = parseInput(renameProjectInputSchema, input)
  return db.transaction((tx) => {
    const project = requireProject(tx, userId, projectId)
    if (project.isInbox) throw new AppError('PROTECTED', 'The Inbox cannot be renamed.')
    assertNameFree(tx, userId, name, project.id)
    tx.update(projects).set({ name }).where(eq(projects.id, project.id)).run()
    return getProject(tx, userId, project.id)
  }, WRITE_TRANSACTION)
}

/** Deletes a project; its tasks, open and done, move to the Inbox. */
export function deleteProject(db: Database, userId: string, projectId: string): void {
  db.transaction((tx) => {
    const project = requireProject(tx, userId, projectId)
    if (project.isInbox) throw new AppError('PROTECTED', 'The Inbox cannot be deleted.')
    const inboxId = getInboxId(tx, userId)
    tx.update(tasks)
      .set({ projectId: inboxId, updatedAt: now() })
      .where(and(eq(tasks.projectId, project.id), eq(tasks.userId, userId)))
      .run()
    tx.delete(projects).where(eq(projects.id, project.id)).run()
  }, WRITE_TRANSACTION)
}
