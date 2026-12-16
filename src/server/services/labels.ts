import { and, asc, count, eq, sql } from 'drizzle-orm'
import { AppError } from '../../shared/errors.ts'
import {
  createLabelInputSchema,
  labelNameSchema,
  type CreateLabelInput,
  type Label,
} from '../../shared/labels.ts'
import { limits } from '../../shared/limits.ts'
import { WRITE_TRANSACTION } from '../db/connection.ts'
import { labels, taskLabels, tasks } from '../db/schema.ts'
import type { Database, Db } from '../types.ts'
import { notFound, parseInput } from './validate.ts'

type LabelRow = typeof labels.$inferSelect

const toLabel = (row: LabelRow, openCount: number): Label => ({
  id: row.id,
  name: row.name,
  createdAt: row.createdAt,
  openCount,
})

/** Own labels by name, each with its number of open tasks. */
export function listLabels(db: Database, userId: string): Label[] {
  const rows = db
    .select({ label: labels, openCount: count(tasks.id) })
    .from(labels)
    .leftJoin(taskLabels, eq(taskLabels.labelId, labels.id))
    .leftJoin(tasks, and(eq(tasks.id, taskLabels.taskId), eq(tasks.status, 'open')))
    .where(eq(labels.userId, userId))
    .groupBy(labels.id)
    .orderBy(sql`${labels.name} collate nocase`, asc(labels.id))
    .all()
  return rows.map((row) => toLabel(row.label, row.openCount))
}

function findLabel(db: Db, userId: string, name: string): LabelRow | undefined {
  return db
    .select()
    .from(labels)
    .where(eq(labels.userId, userId))
    .all()
    .find((row) => row.name.toLowerCase() === name.toLowerCase())
}

function insertLabel(db: Db, userId: string, name: string): LabelRow {
  const existing = db.select({ value: count() }).from(labels).where(eq(labels.userId, userId)).get()
  if ((existing?.value ?? 0) >= limits.labelsPerUser) {
    throw new AppError('LIMIT_REACHED', `You can have at most ${limits.labelsPerUser} labels.`)
  }
  return db.insert(labels).values({ userId, name }).returning().get()
}

/** Creates a label; a name already used (in any letter case) is a `CONFLICT`. */
export function createLabel(db: Database, userId: string, input: CreateLabelInput): Label {
  const { name } = parseInput(createLabelInputSchema, input)
  return db.transaction((tx) => {
    if (findLabel(tx, userId, name)) {
      throw new AppError('CONFLICT', 'You already have a label with that name.', {
        name: 'This name is already used.',
      })
    }
    return toLabel(insertLabel(tx, userId, name), 0)
  }, WRITE_TRANSACTION)
}

/**
 * The ids of the labels with these names, creating the ones that do not exist yet. A name matches
 * an existing label whatever its letter case, and a name given twice counts once.
 */
export function ensureLabels(db: Db, userId: string, names: readonly string[]): string[] {
  const ids = new Map<string, string>()
  for (const raw of names) {
    const name = parseInput(labelNameSchema, raw)
    const key = name.toLowerCase()
    if (ids.has(key)) continue
    const row = findLabel(db, userId, name) ?? insertLabel(db, userId, name)
    ids.set(key, row.id)
  }
  return [...ids.values()]
}

/** Removes the label from its tasks and deletes it; no task is deleted. */
export function deleteLabel(db: Database, userId: string, labelId: string): void {
  const removed = db
    .delete(labels)
    .where(and(eq(labels.id, labelId), eq(labels.userId, userId)))
    .returning({ id: labels.id })
    .all()
  if (removed.length === 0) throw notFound('label')
}
