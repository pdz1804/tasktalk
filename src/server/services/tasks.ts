import { and, asc, count, eq, exists, inArray, lte, gte, gt, sql, type SQL } from 'drizzle-orm'
import { AppError } from '../../shared/errors.ts'
import { limits } from '../../shared/limits.ts'
import { nextRecurrenceDate } from '../../shared/dates.ts'
import { recurrenceRuleSchema } from '../../shared/recurrence.ts'
import {
  createSubtaskInputSchema,
  updateSubtaskInputSchema,
  type Subtask,
} from '../../shared/subtasks.ts'
import {
  createTaskInputSchema,
  bulkTaskInputSchema,
  listTasksQuerySchema,
  taskCountsQuerySchema,
  updateTaskInputSchema,
  type CreateTaskInput,
  type BulkTaskInput,
  type ListTasksQuery,
  type Task,
  type TaskCounts,
  type TaskCountsQuery,
  type UpdateTaskInput,
} from '../../shared/tasks.ts'
import { registerFold, WRITE_TRANSACTION } from '../db/connection.ts'
import { labels, projects, subtasks, taskLabels, tasks } from '../db/schema.ts'
import type { Database, Db } from '../types.ts'
import { ensureLabels } from './labels.ts'
import { getInboxId, requireProject } from './projects.ts'
import { notFound, now, parseInput } from './validate.ts'

type TaskRow = typeof tasks.$inferSelect

/** At most this many ids go into one `in (...)` list. */
const CHUNK = 500

const toTask = (
  row: TaskRow,
  projectName: string,
  labelNames: string[],
  subtaskCount: number,
  doneSubtaskCount: number,
): Task => ({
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
  recurrence: row.recurrence ? recurrenceRuleSchema.parse(JSON.parse(row.recurrence)) : null,
  subtaskCount,
  doneSubtaskCount,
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
  const taskIds = rows.map((row) => row.task.id)
  const names = labelNamesFor(db, taskIds)
  const counts = new Map<string, { total: number; done: number }>()
  for (let start = 0; start < taskIds.length; start += CHUNK) {
    const batch = taskIds.slice(start, start + CHUNK)
    const checklistRows = db
      .select({ taskId: subtasks.taskId, done: subtasks.done })
      .from(subtasks)
      .where(inArray(subtasks.taskId, batch))
      .all()
    for (const item of checklistRows) {
      const current = counts.get(item.taskId) ?? { total: 0, done: 0 }
      current.total += 1
      if (item.done) current.done += 1
      counts.set(item.taskId, current)
    }
  }
  return rows.map((row) => {
    const checklist = counts.get(row.task.id) ?? { total: 0, done: 0 }
    return toTask(
      row.task,
      row.projectName,
      names.get(row.task.id) ?? [],
      checklist.total,
      checklist.done,
    )
  })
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

function toSubtask(row: typeof subtasks.$inferSelect): Subtask {
  return { id: row.id, title: row.title, done: row.done, position: row.position }
}

export function listSubtasks(db: Database, userId: string, taskId: string): Subtask[] {
  loadTask(db, userId, taskId)
  return db
    .select()
    .from(subtasks)
    .where(eq(subtasks.taskId, taskId))
    .orderBy(asc(subtasks.position))
    .all()
    .map(toSubtask)
}

export function createSubtask(
  db: Database,
  userId: string,
  taskId: string,
  input: unknown,
): Subtask {
  const data = parseInput(createSubtaskInputSchema, input)
  return db.transaction((tx) => {
    loadTask(tx, userId, taskId)
    const current = tx
      .select()
      .from(subtasks)
      .where(eq(subtasks.taskId, taskId))
      .orderBy(asc(subtasks.position))
      .all()
    if (current.length >= limits.subtasksPerTask)
      throw new AppError(
        'LIMIT_REACHED',
        `A task can have at most ${limits.subtasksPerTask} checklist items.`,
      )
    const row = tx
      .insert(subtasks)
      .values({ taskId, title: data.title, position: (current.at(-1)?.position ?? 0) + 1 })
      .returning()
      .get()
    return toSubtask(row)
  }, WRITE_TRANSACTION)
}

export function updateSubtask(
  db: Database,
  userId: string,
  taskId: string,
  subtaskId: string,
  input: unknown,
): Subtask {
  const data = parseInput(updateSubtaskInputSchema, input)
  return db.transaction((tx) => {
    loadTask(tx, userId, taskId)
    const changed = tx
      .update(subtasks)
      .set(data)
      .where(and(eq(subtasks.id, subtaskId), eq(subtasks.taskId, taskId)))
      .returning()
      .get()
    if (!changed) throw notFound('subtask')
    return toSubtask(changed)
  }, WRITE_TRANSACTION)
}

export function deleteSubtask(
  db: Database,
  userId: string,
  taskId: string,
  subtaskId: string,
): void {
  db.transaction((tx) => {
    loadTask(tx, userId, taskId)
    const removed = tx
      .delete(subtasks)
      .where(and(eq(subtasks.id, subtaskId), eq(subtasks.taskId, taskId)))
      .returning()
      .get()
    if (!removed) throw notFound('subtask')
    const remaining = tx
      .select()
      .from(subtasks)
      .where(eq(subtasks.taskId, taskId))
      .orderBy(asc(subtasks.position))
      .all()
    const offset = remaining.reduce((maximum, row) => Math.max(maximum, row.position), 0)
    for (let index = 0; index < remaining.length; index += 1)
      tx.update(subtasks)
        .set({ position: offset + index + 1 })
        .where(eq(subtasks.id, remaining[index]!.id))
        .run()
    for (let index = 0; index < remaining.length; index += 1)
      tx.update(subtasks)
        .set({ position: index + 1 })
        .where(eq(subtasks.id, remaining[index]!.id))
        .run()
  }, WRITE_TRANSACTION)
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
        recurrence: data.recurrence ? JSON.stringify(data.recurrence) : null,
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
    const existing = loadTask(tx, userId, taskId)
    const resultingDueDate = data.dueDate === undefined ? existing.dueDate : data.dueDate
    if (data.recurrence != null && resultingDueDate === null)
      throw new AppError('VALIDATION_ERROR', 'A repeat rule needs a due date.', {
        recurrence: 'A repeat rule needs a due date.',
      })
    const patch: Partial<typeof tasks.$inferInsert> = { updatedAt: now() }
    if (data.title !== undefined) patch.title = data.title
    if (data.notes !== undefined) patch.notes = emptyToNull(data.notes)
    if (data.dueDate !== undefined) patch.dueDate = data.dueDate
    if (data.recurrence !== undefined)
      patch.recurrence = data.recurrence ? JSON.stringify(data.recurrence) : null
    else if (data.dueDate === null) patch.recurrence = null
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
  return db.transaction((tx) => {
    completeInTransaction(tx, userId, taskId)
    return loadTask(tx, userId, taskId)
  }, WRITE_TRANSACTION)
}

function completeInTransaction(tx: Db, userId: string, taskId: string): void {
  const row = tx
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)))
    .get()
  if (!row) throw notFound('task')
  if (row.status === 'done') return
  const rule = row.recurrence ? recurrenceRuleSchema.parse(JSON.parse(row.recurrence)) : null
  const next =
    rule && row.dueDate && !row.recurrenceAdvanced ? nextRecurrenceDate(row.dueDate, rule) : null
  const stamp = now()
  if (next) {
    const total =
      tx.select({ value: count() }).from(tasks).where(eq(tasks.userId, userId)).get()?.value ?? 0
    if (total >= limits.tasksPerUser)
      throw new AppError('LIMIT_REACHED', `You can have at most ${limits.tasksPerUser} tasks.`)
  }
  tx.update(tasks)
    .set({
      status: 'done',
      completedAt: stamp,
      recurrenceAdvanced: row.recurrenceAdvanced || Boolean(rule),
      updatedAt: stamp,
    })
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)))
    .run()
  if (!next) return
  const successor = tx
    .insert(tasks)
    .values({
      userId,
      projectId: row.projectId,
      title: row.title,
      notes: row.notes,
      dueDate: next,
      priority: row.priority,
      recurrence: row.recurrence,
    })
    .returning()
    .get()
  const oldSubtasks = tx
    .select()
    .from(subtasks)
    .where(eq(subtasks.taskId, taskId))
    .orderBy(asc(subtasks.position))
    .all()
  if (oldSubtasks.length)
    tx.insert(subtasks)
      .values(
        oldSubtasks.map((item, index) => ({
          taskId: successor.id,
          title: item.title,
          done: false,
          position: index + 1,
        })),
      )
      .run()
  const labelIds = tx
    .select({ id: taskLabels.labelId })
    .from(taskLabels)
    .where(eq(taskLabels.taskId, taskId))
    .all()
  if (labelIds.length)
    tx.insert(taskLabels)
      .values(labelIds.map(({ id }) => ({ taskId: successor.id, labelId: id })))
      .run()
}

export function bulkUpdateTasks(db: Database, userId: string, input: BulkTaskInput): void {
  const data = parseInput(bulkTaskInputSchema, input)
  db.transaction((tx) => {
    const owned = tx
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(eq(tasks.userId, userId), inArray(tasks.id, data.taskIds)))
      .all()
    if (owned.length !== data.taskIds.length) throw notFound('task')
    const stamp = now()
    if (data.action === 'move') requireProject(tx, userId, data.projectId)
    if (data.action === 'complete') {
      for (const taskId of data.taskIds) completeInTransaction(tx, userId, taskId)
      return
    }
    if (data.action === 'reopen') {
      tx.update(tasks)
        .set({ status: 'open', completedAt: null, updatedAt: stamp })
        .where(
          and(eq(tasks.userId, userId), eq(tasks.status, 'done'), inArray(tasks.id, data.taskIds)),
        )
        .run()
      return
    }
    if (data.action === 'delete') {
      tx.delete(tasks)
        .where(and(eq(tasks.userId, userId), inArray(tasks.id, data.taskIds)))
        .run()
      return
    }
    const patch: Partial<typeof tasks.$inferInsert> = { updatedAt: stamp }
    if (data.action === 'move') patch.projectId = data.projectId
    if (data.action === 'setPriority') patch.priority = data.priority
    if (data.action === 'setDueDate') {
      patch.dueDate = data.dueDate
      if (data.dueDate === null) patch.recurrence = null
    }
    tx.update(tasks)
      .set(patch)
      .where(and(eq(tasks.userId, userId), inArray(tasks.id, data.taskIds)))
      .run()
  }, WRITE_TRANSACTION)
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
  const { today, timeZone = 'UTC' } = parseInput(taskCountsQuerySchema, input)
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
  const completed = db
    .select({ completedAt: tasks.completedAt })
    .from(tasks)
    .where(and(eq(tasks.userId, userId), eq(tasks.status, 'done')))
    .all()
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  const doneToday = completed.filter(
    ({ completedAt }) => completedAt !== null && formatter.format(new Date(completedAt)) === today,
  ).length
  return { inbox: row?.inbox ?? 0, today: row?.today ?? 0, upcoming: row?.upcoming ?? 0, doneToday }
}
