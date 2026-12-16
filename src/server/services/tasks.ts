import { and, asc, count, eq, exists, inArray, lte, gte, gt, sql, type SQL } from 'drizzle-orm'
import { AppError } from '../../shared/errors.ts'
import { limits } from '../../shared/limits.ts'
import {
  createTaskInputSchema,
  listTasksQuerySchema,
  taskCountsQuerySchema,
  updateTaskInputSchema,
  type CreateTaskInput,
  type ListTasksQuery,
  type Task,
  type TaskCounts,
  type TaskCountsQuery,
  type UpdateTaskInput,
} from '../../shared/tasks.ts'
import { registerFold, WRITE_TRANSACTION } from '../db/connection.ts'
import { labels, projects, taskLabels, tasks } from '../db/schema.ts'
import type { Database, Db } from '../types.ts'
import { ensureLabels } from './labels.ts'
import { getInboxId, requireProject } from './projects.ts'
import { notFound, now, parseInput } from './validate.ts'

type TaskRow = typeof tasks.$inferSelect

/** At most this many ids go into one `in (...)` list. */
const CHUNK = 500

const toTask = (row: TaskRow, projectName: string, labelNames: string[]): Task => ({
  id: row.id,
  projectId: row.projectId,
  projectName,
  title: row.title,
  notes: row.notes,
  dueDate: row.dueDate,
  priority: row.priority,
  status: row.status,
  completedAt: row.completedAt,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  labels: labelNames,
})

/** Label names per task id, alphabetical, for the given tasks. */
function labelNamesFor(db: Db, taskIds: string[]): Map<string, string[]> {
  const byTask = new Map<string, string[]>()
  for (let start = 0; start < taskIds.length; start += CHUNK) {
    const rows = db
      .select({ taskId: taskLabels.taskId, name: labels.name })
      .from(taskLabels)
      .innerJoin(labels, eq(labels.id, taskLabels.labelId))
      .where(inArray(taskLabels.taskId, taskIds.slice(start, start + CHUNK)))
      .all()
    for (const { taskId, name } of rows) byTask.set(taskId, [...(byTask.get(taskId) ?? []), name])
  }
  for (const names of byTask.values()) {
    names.sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }) || (a < b ? -1 : 1))
  }
  return byTask
}

function hydrate(db: Db, rows: { task: TaskRow; projectName: string }[]): Task[] {
  const names = labelNamesFor(
    db,
    rows.map((row) => row.task.id),
  )
  return rows.map((row) => toTask(row.task, row.projectName, names.get(row.task.id) ?? []))
}

function loadTask(db: Db, userId: string, taskId: string): Task {
  const row = db
    .select({ task: tasks, projectName: projects.name })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)))
    .get()
  if (!row) throw notFound('task')
  return hydrate(db, [row])[0] as Task
}

const emptyToNull = (notes: string | null | undefined): string | null => (notes ? notes : null)

function replaceLabels(db: Db, userId: string, taskId: string, names: readonly string[]): void {
  const ids = ensureLabels(db, userId, names)
  db.delete(taskLabels).where(eq(taskLabels.taskId, taskId)).run()
  if (ids.length > 0) {
    db.insert(taskLabels)
      .values(ids.map((labelId) => ({ taskId, labelId })))
      .run()
  }
}

export function getTask(db: Database, userId: string, taskId: string): Task {
  return loadTask(db, userId, taskId)
}

export function createTask(db: Database, userId: string, input: CreateTaskInput): Task {
  const data = parseInput(createTaskInputSchema, input)
  return db.transaction((tx) => {
    const total = tx.select({ value: count() }).from(tasks).where(eq(tasks.userId, userId)).get()
    if ((total?.value ?? 0) >= limits.tasksPerUser) {
      throw new AppError('LIMIT_REACHED', `You can have at most ${limits.tasksPerUser} tasks.`)
    }
    const projectId =
      data.projectId === undefined
        ? getInboxId(tx, userId)
        : requireProject(tx, userId, data.projectId).id
    const row = tx
      .insert(tasks)
      .values({
        userId,
        projectId,
        title: data.title,
        notes: emptyToNull(data.notes),
        dueDate: data.dueDate ?? null,
        priority: data.priority,
      })
      .returning()
      .get()
    if (data.labels) replaceLabels(tx, userId, row.id, data.labels)
    return loadTask(tx, userId, row.id)
  }, WRITE_TRANSACTION)
}

export function updateTask(
  db: Database,
  userId: string,
  taskId: string,
  input: UpdateTaskInput,
): Task {
  const data = parseInput(updateTaskInputSchema, input)
  return db.transaction((tx) => {
    loadTask(tx, userId, taskId)
    const patch: Partial<typeof tasks.$inferInsert> = { updatedAt: now() }
    if (data.title !== undefined) patch.title = data.title
    if (data.notes !== undefined) patch.notes = emptyToNull(data.notes)
    if (data.dueDate !== undefined) patch.dueDate = data.dueDate
    if (data.priority !== undefined) patch.priority = data.priority
    if (data.projectId !== undefined)
      patch.projectId = requireProject(tx, userId, data.projectId).id
    tx.update(tasks)
      .set(patch)
      .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)))
      .run()
    if (data.labels !== undefined) replaceLabels(tx, userId, taskId, data.labels)
    return loadTask(tx, userId, taskId)
  }, WRITE_TRANSACTION)
}

function setStatus(db: Database, userId: string, taskId: string, done: boolean): Task {
  return db.transaction((tx) => {
    const task = loadTask(tx, userId, taskId)
    if ((task.status === 'done') === done) return task
    const stamp = now()
    tx.update(tasks)
      .set({
        status: done ? 'done' : 'open',
        completedAt: done ? stamp : null,
        updatedAt: stamp,
      })
      .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)))
      .run()
    return loadTask(tx, userId, taskId)
  }, WRITE_TRANSACTION)
}

/** Completes a task; a task that is already done is returned unchanged. */
export function completeTask(db: Database, userId: string, taskId: string): Task {
  return setStatus(db, userId, taskId, true)
}

/** Reopens a task; a task that is already open is returned unchanged. */
export function reopenTask(db: Database, userId: string, taskId: string): Task {
  return setStatus(db, userId, taskId, false)
}

export function deleteTask(db: Database, userId: string, taskId: string): void {
  const removed = db
    .delete(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)))
    .returning({ id: tasks.id })
    .all()
  if (removed.length === 0) throw notFound('task')
}

const priorityOrder = sql`case ${tasks.priority} when 'urgent' then 0 when 'high' then 1 when 'medium' then 2 else 3 end`

/**
 * Tasks of one person for a view and filters, sorted by due date (no date last), priority
 * (urgent first) and title. A foreign or unknown `projectId` is `NOT_FOUND`.
 */
export function listTasks(db: Database, userId: string, input: ListTasksQuery): Task[] {
  const query = parseInput(listTasksQuerySchema, input)
  const where: (SQL | undefined)[] = [eq(tasks.userId, userId)]
  if (query.q || query.label !== undefined) registerFold(db.$client)

  if (query.projectId !== undefined) {
    where.push(eq(tasks.projectId, requireProject(db, userId, query.projectId).id))
  }
  switch (query.view) {
    case 'inbox':
      where.push(eq(projects.isInbox, true))
      break
    case 'today':
      where.push(lte(tasks.dueDate, query.today))
      break
    case 'upcoming':
      where.push(gt(tasks.dueDate, query.today))
      break
    default:
      break
  }
  if (query.label !== undefined) {
    const wanted = query.label.toLowerCase()
    where.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(taskLabels)
          .innerJoin(labels, eq(labels.id, taskLabels.labelId))
          .where(and(eq(taskLabels.taskId, tasks.id), sql`fold(${labels.name}) = ${wanted}`)),
      ),
    )
  }
  if (query.status !== 'all') where.push(eq(tasks.status, query.status))
  if (query.priority !== undefined) where.push(eq(tasks.priority, query.priority))
  if (query.dueFrom !== undefined) where.push(gte(tasks.dueDate, query.dueFrom))
  if (query.dueTo !== undefined) where.push(lte(tasks.dueDate, query.dueTo))
  if (query.q) {
    const needle = query.q.toLowerCase()
    where.push(
      sql`(instr(fold(${tasks.title}), ${needle}) > 0 or instr(fold(coalesce(${tasks.notes}, '')), ${needle}) > 0)`,
    )
  }

  const listing = db
    .select({ task: tasks, projectName: projects.name })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(and(...where))
    .orderBy(
      sql`${tasks.dueDate} is null`,
      asc(tasks.dueDate),
      priorityOrder,
      sql`${tasks.title} collate nocase`,
      asc(tasks.id),
    )
    .$dynamic()
  const rows = (query.limit === undefined ? listing : listing.limit(query.limit)).all()
  return hydrate(db, rows)
}

/** Open tasks behind the sidebar: the Inbox, due today or earlier, due after today. */
export function taskCounts(db: Database, userId: string, input: TaskCountsQuery): TaskCounts {
  const { today } = parseInput(taskCountsQuerySchema, input)
  const row = db
    .select({
      inbox: sql<number>`coalesce(sum(case when ${projects.isInbox} = 1 then 1 else 0 end), 0)`,
      today: sql<number>`coalesce(sum(case when ${tasks.dueDate} <= ${today} then 1 else 0 end), 0)`,
      upcoming: sql<number>`coalesce(sum(case when ${tasks.dueDate} > ${today} then 1 else 0 end), 0)`,
    })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(and(eq(tasks.userId, userId), eq(tasks.status, 'open')))
    .get()
  return { inbox: row?.inbox ?? 0, today: row?.today ?? 0, upcoming: row?.upcoming ?? 0 }
}
