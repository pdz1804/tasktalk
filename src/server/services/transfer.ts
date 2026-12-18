import { asc, count, eq, inArray } from 'drizzle-orm'
import { AppError } from '../../shared/errors.ts'
import { limits } from '../../shared/limits.ts'
import { dataExportV1Schema, type DataExportV1 } from '../../shared/transfer.ts'
import { WRITE_TRANSACTION } from '../db/connection.ts'
import { labels, projects, subtasks, taskLabels, tasks } from '../db/schema.ts'
import type { Database } from '../types.ts'
import { getInboxId } from './projects.ts'

function invalidDocument(error: { issues: { path: PropertyKey[]; message: string }[] }): AppError {
  const fields: Record<string, string> = {}
  for (const issue of error.issues) {
    const path = issue.path.map((part) => (typeof part === 'number' ? part + 1 : String(part)))
    const key =
      ['projects', 'labels', 'tasks'].includes(String(path[0])) && typeof issue.path[1] === 'number'
        ? path.join('.')
        : 'file'
    fields[key] ??= issue.message
  }
  return new AppError('VALIDATION_ERROR', 'The import file is not valid.', fields)
}

export function exportData(db: Database, userId: string): DataExportV1 {
  return db.transaction((tx) => {
    const projectRows = tx
      .select()
      .from(projects)
      .where(eq(projects.userId, userId))
      .orderBy(asc(projects.id))
      .all()
    const labelRows = tx
      .select()
      .from(labels)
      .where(eq(labels.userId, userId))
      .orderBy(asc(labels.id))
      .all()
    const projectRefs = new Map(projectRows.map((row, index) => [row.id, index + 1]))
    const labelRefs = new Map(labelRows.map((row, index) => [row.id, index + 1]))
    const taskRows = tx
      .select()
      .from(tasks)
      .where(eq(tasks.userId, userId))
      .orderBy(asc(tasks.id))
      .all()
    const labelsByTask = new Map<string, number[]>()
    const subtasksByTask = new Map<string, { title: string; done: boolean }[]>()
    for (let start = 0; start < taskRows.length; start += 500) {
      const taskIds = taskRows.slice(start, start + 500).map(({ id }) => id)
      const links = tx
        .select({ taskId: taskLabels.taskId, labelId: taskLabels.labelId })
        .from(taskLabels)
        .where(inArray(taskLabels.taskId, taskIds))
        .all()
      for (const link of links) {
        const refs = labelsByTask.get(link.taskId) ?? []
        const ref = labelRefs.get(link.labelId)
        if (ref !== undefined) refs.push(ref)
        labelsByTask.set(link.taskId, refs)
      }
      const checklist = tx
        .select({ taskId: subtasks.taskId, title: subtasks.title, done: subtasks.done })
        .from(subtasks)
        .where(inArray(subtasks.taskId, taskIds))
        .orderBy(asc(subtasks.position))
        .all()
      for (const item of checklist) {
        const items = subtasksByTask.get(item.taskId) ?? []
        items.push({ title: item.title, done: item.done })
        subtasksByTask.set(item.taskId, items)
      }
    }
    const document = {
      formatVersion: 1 as const,
      projects: projectRows.map((row, index) => ({
        ref: index + 1,
        name: row.name,
        isInbox: row.isInbox,
        createdAt: row.createdAt,
      })),
      labels: labelRows.map((row, index) => ({
        ref: index + 1,
        name: row.name,
        createdAt: row.createdAt,
      })),
      tasks: taskRows.map((task) => ({
        projectRef: projectRefs.get(task.projectId)!,
        labelRefs: labelsByTask.get(task.id) ?? [],
        title: task.title,
        notes: task.notes,
        dueDate: task.dueDate,
        priority: task.priority,
        status: task.status,
        completedAt: task.completedAt,
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
        recurrence: task.recurrence ? JSON.parse(task.recurrence) : null,
        recurrenceAdvanced: task.recurrenceAdvanced,
        subtasks: subtasksByTask.get(task.id) ?? [],
      })),
    }
    return dataExportV1Schema.parse(document)
  })
}

function protectCell(value: string): string {
  const formula = /^(?:[\t\r\n]|\s*[=+\-@＝＋－＠])/u.test(value)
  return (formula ? `'${value}` : value).replaceAll('"', '""')
}

function csvCell(value: string | null): string {
  if (value === null) return ''
  const safe = protectCell(value)
  return /[",\r\n]/u.test(safe) ? `"${safe}"` : safe
}

export function exportTasksCsv(db: Database, userId: string): string {
  const document = exportData(db, userId)
  const projectName = new Map(document.projects.map((project) => [project.ref, project.name]))
  const rows = [
    [
      'project',
      'title',
      'notes',
      'dueDate',
      'priority',
      'status',
      'completedAt',
      'createdAt',
      'updatedAt',
      'labels',
    ].join(','),
    ...document.tasks.map((task) =>
      [
        projectName.get(task.projectRef)!,
        task.title,
        task.notes,
        task.dueDate,
        task.priority,
        task.status,
        task.completedAt,
        task.createdAt,
        task.updatedAt,
        JSON.stringify(
          task.labelRefs.map(
            (ref) => document.labels.find((label) => label.ref === ref)?.name ?? '',
          ),
        ),
      ]
        .map(csvCell)
        .join(','),
    ),
  ]
  return `${rows.join('\r\n')}\r\n`
}

export function importData(db: Database, userId: string, input: unknown): void {
  const parsed = dataExportV1Schema.safeParse(input)
  if (!parsed.success) throw invalidDocument(parsed.error)
  const document = parsed.data
  db.transaction((tx) => {
    const ownedProjects = tx.select().from(projects).where(eq(projects.userId, userId)).all()
    const ownedLabels = tx.select().from(labels).where(eq(labels.userId, userId)).all()
    const projectByName = new Map(ownedProjects.map((row) => [row.name.toLowerCase(), row]))
    const labelByName = new Map(ownedLabels.map((row) => [row.name.toLowerCase(), row]))
    const projectMap = new Map<number, string>()
    for (const source of document.projects) {
      const found = source.isInbox
        ? ownedProjects.find((row) => row.isInbox)
        : projectByName.get(source.name.toLowerCase())
      if (found) projectMap.set(source.ref, found.id)
    }
    const inboxId = getInboxId(tx, userId)
    const newProjects = document.projects.filter((row) => !projectMap.has(row.ref) && !row.isInbox)
    const newLabels = document.labels.filter((row) => !labelByName.has(row.name.toLowerCase()))
    const taskCount =
      tx.select({ value: count() }).from(tasks).where(eq(tasks.userId, userId)).get()?.value ?? 0
    const projectCount = ownedProjects.filter((row) => !row.isInbox).length
    if (projectCount + newProjects.length > limits.projectsPerUser)
      throw new AppError('LIMIT_REACHED', 'The import would exceed the project limit.', {
        projects: 'Project limit exceeded.',
      })
    if (ownedLabels.length + newLabels.length > limits.labelsPerUser)
      throw new AppError('LIMIT_REACHED', 'The import would exceed the label limit.', {
        labels: 'Label limit exceeded.',
      })
    if (taskCount + document.tasks.length > limits.tasksPerUser)
      throw new AppError('LIMIT_REACHED', 'The import would exceed the task limit.', {
        tasks: 'Task limit exceeded.',
      })
    for (const source of newProjects) {
      const row = tx
        .insert(projects)
        .values({ userId, name: source.name, isInbox: false, createdAt: source.createdAt })
        .returning()
        .get()
      projectMap.set(source.ref, row.id)
    }
    const labelMap = new Map<number, string>()
    for (const source of document.labels) {
      const found = labelByName.get(source.name.toLowerCase())
      const row =
        found ??
        tx
          .insert(labels)
          .values({ userId, name: source.name, createdAt: source.createdAt })
          .returning()
          .get()
      labelMap.set(source.ref, row.id)
    }
    for (const source of document.tasks) {
      const projectId = projectMap.get(source.projectRef) ?? inboxId
      const row = tx
        .insert(tasks)
        .values({
          userId,
          projectId,
          title: source.title,
          notes: source.notes,
          dueDate: source.dueDate,
          priority: source.priority,
          status: source.status,
          completedAt: source.completedAt,
          createdAt: source.createdAt,
          updatedAt: source.updatedAt,
          recurrence: source.recurrence ? JSON.stringify(source.recurrence) : null,
          recurrenceAdvanced: source.recurrenceAdvanced,
        })
        .returning()
        .get()
      const labelIds = source.labelRefs.map((ref) => labelMap.get(ref)!).filter(Boolean)
      if (labelIds.length)
        tx.insert(taskLabels)
          .values(labelIds.map((labelId) => ({ taskId: row.id, labelId })))
          .run()
      if (source.subtasks.length)
        tx.insert(subtasks)
          .values(
            source.subtasks.map((item, index) => ({
              taskId: row.id,
              title: item.title,
              done: item.done,
              position: index + 1,
            })),
          )
          .run()
    }
  }, WRITE_TRANSACTION)
}
