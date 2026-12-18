import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { labels, projects, tasks } from '../../../src/server/db/schema.ts'
import { createProject } from '../../../src/server/services/projects.ts'
import { createTask } from '../../../src/server/services/tasks.ts'
import { exportData, exportTasksCsv, importData } from '../../../src/server/services/transfer.ts'
import { createTestDatabase, createTestUser } from '../../helpers/db.ts'

describe('portable data services', () => {
  it('round-trips task state and relationships with fresh ids', () => {
    const db = createTestDatabase()
    const ann = createTestUser(db)
    const bob = createTestUser(db)
    const project = createProject(db, ann.id, { name: 'Garden' })
    createTask(db, ann.id, {
      title: 'Plant seeds',
      projectId: project.id,
      dueDate: '2026-12-20',
      recurrence: { kind: 'weekly', weekdays: [2, 4] },
      labels: ['spring'],
    })
    const doc = exportData(db, ann.id)
    importData(db, bob.id, doc)
    const restored = exportData(db, bob.id)
    expect(restored.tasks).toHaveLength(1)
    expect(restored.tasks[0]).toMatchObject({
      title: 'Plant seeds',
      recurrence: { kind: 'weekly', weekdays: [2, 4] },
      labelRefs: [1],
    })
    expect(restored.projects.find((row) => row.name === 'Garden')).toBeDefined()
    expect(exportData(db, ann.id).tasks).toHaveLength(1)
  })

  it('maps validation row paths to 1-based fields and preserves all-or-nothing behavior', () => {
    const db = createTestDatabase()
    const ann = createTestUser(db)
    const valid = exportData(db, ann.id)
    const invalid = {
      ...valid,
      tasks: [
        {
          projectRef: valid.projects[0]!.ref,
          labelRefs: [],
          title: 'Bad status',
          notes: null,
          dueDate: null,
          priority: 'low',
          status: 'done',
          completedAt: null,
          createdAt: '2026-12-18T00:00:00.000Z',
          updatedAt: '2026-12-18T00:00:00.000Z',
          recurrence: null,
          recurrenceAdvanced: false,
          subtasks: [],
        },
      ],
    }
    expect(() => importData(db, ann.id, invalid)).toThrow(
      expect.objectContaining({
        fields: expect.objectContaining({ 'tasks.1.completedAt': expect.any(String) }),
      }),
    )
    expect(exportData(db, ann.id).tasks).toHaveLength(0)
  })

  it('maps every nested numeric issue path segment to 1-based field keys', () => {
    const db = createTestDatabase()
    const ann = createTestUser(db)
    const task = createTask(db, ann.id, { title: 'Nested row' })
    const valid = exportData(db, ann.id)
    const invalid = {
      ...valid,
      tasks: [{ ...valid.tasks[0]!, subtasks: [{ title: '', done: false }] }],
    }
    expect(() => importData(db, ann.id, invalid)).toThrow(
      expect.objectContaining({
        fields: expect.objectContaining({ 'tasks.1.subtasks.1.title': expect.any(String) }),
      }),
    )
    expect(exportData(db, ann.id).tasks[0]?.title).toBe(task.title)
  })

  it('reuses destination projects and labels by case-insensitive name', () => {
    const db = createTestDatabase()
    const source = createTestUser(db)
    const target = createTestUser(db)
    const sourceProject = createProject(db, source.id, { name: 'Garden' })
    createTask(db, source.id, {
      title: 'Imported',
      projectId: sourceProject.id,
      labels: ['Spring'],
    })
    const targetProject = createProject(db, target.id, { name: 'garden' })
    createTask(db, target.id, { title: 'Existing', labels: ['spring'] })
    importData(db, target.id, exportData(db, source.id))
    expect(db.select().from(projects).where(eq(projects.userId, target.id)).all()).toHaveLength(2)
    expect(db.select().from(labels).where(eq(labels.userId, target.id)).all()).toHaveLength(1)
    expect(
      exportData(db, target.id).tasks.find(({ title }) => title === 'Imported')?.projectRef,
    ).toBe(exportData(db, target.id).projects.find(({ name }) => name === targetProject.name)?.ref)
  })

  it('imports successfully at the task cap when project and label names are already matched', () => {
    const db = createTestDatabase()
    const source = createTestUser(db)
    const target = createTestUser(db)
    const sourceProject = createProject(db, source.id, { name: 'Garden' })
    createTask(db, source.id, {
      title: 'Imported at cap',
      projectId: sourceProject.id,
      labels: ['Spring'],
    })
    const targetProject = createProject(db, target.id, { name: 'garden' })
    createTask(db, target.id, { title: 'Matched label', labels: ['spring'] })
    const createdAt = '2026-12-18T00:00:00.000Z'
    const insert = db.$client.prepare(
      "insert into tasks (id, user_id, project_id, title, priority, status, created_at, updated_at) values (?, ?, ?, 'Filler', 'medium', 'open', ?, ?)",
    )
    const fill = db.$client.transaction(() => {
      for (let index = 1; index < 9_999; index += 1)
        insert.run(`exact-cap-${index}`, target.id, target.inboxId, createdAt, createdAt)
    })
    fill()
    importData(db, target.id, exportData(db, source.id))
    expect(db.select().from(tasks).where(eq(tasks.userId, target.id)).all()).toHaveLength(10_000)
    const imported = exportData(db, target.id).tasks.find(
      ({ title }) => title === 'Imported at cap',
    )
    expect(imported?.projectRef).toBe(
      exportData(db, target.id).projects.find(({ name }) => name === targetProject.name)?.ref,
    )
  })

  it('enforces mapped project, label, and task caps without partial writes', () => {
    const createdAt = '2026-12-18T00:00:00.000Z'
    const projectDb = createTestDatabase()
    const projectUser = createTestUser(projectDb)
    const projectInsert = projectDb.$client.prepare(
      'insert into projects (id, user_id, name, is_inbox, created_at) values (?, ?, ?, 0, ?)',
    )
    for (let index = 0; index < 50; index += 1)
      projectInsert.run(`project-${index}`, projectUser.id, `Project ${index}`, createdAt)
    const projectDocument = exportData(projectDb, projectUser.id)
    projectDocument.projects.push({ ref: 100, name: 'New project', isInbox: false, createdAt })
    expect(() => importData(projectDb, projectUser.id, projectDocument)).toThrow(
      expect.objectContaining({ code: 'LIMIT_REACHED' }),
    )
    expect(projectDb.select().from(projects).all()).toHaveLength(51)

    const labelDb = createTestDatabase()
    const labelUser = createTestUser(labelDb)
    const labelInsert = labelDb.$client.prepare(
      'insert into labels (id, user_id, name, created_at) values (?, ?, ?, ?)',
    )
    for (let index = 0; index < 100; index += 1)
      labelInsert.run(`label-${index}`, labelUser.id, `Label ${index}`, createdAt)
    const labelDocument = exportData(labelDb, labelUser.id)
    labelDocument.labels.push({ ref: 101, name: 'New label', createdAt })
    expect(() => importData(labelDb, labelUser.id, labelDocument)).toThrow(
      expect.objectContaining({ code: 'LIMIT_REACHED' }),
    )
    expect(labelDb.select().from(labels).all()).toHaveLength(100)

    const taskDb = createTestDatabase()
    const source = createTestUser(taskDb)
    const target = createTestUser(taskDb)
    createTask(taskDb, source.id, { title: 'Would exceed task cap' })
    const taskDocument = exportData(taskDb, source.id)
    taskDocument.projects.push({ ref: 2, name: 'New project', isInbox: false, createdAt })
    taskDocument.labels.push({ ref: 1, name: 'New label', createdAt })
    taskDocument.tasks[0]!.projectRef = 2
    taskDocument.tasks[0]!.labelRefs = [1]
    const taskInsert = taskDb.$client.prepare(
      "insert into tasks (id, user_id, project_id, title, priority, status, created_at, updated_at) values (?, ?, ?, 'Existing', 'medium', 'open', ?, ?)",
    )
    const fillTasks = taskDb.$client.transaction(() => {
      for (let index = 0; index < 10_000; index += 1)
        taskInsert.run(`task-${index}`, target.id, target.inboxId, createdAt, createdAt)
    })
    fillTasks()
    expect(() => importData(taskDb, target.id, taskDocument)).toThrow(
      expect.objectContaining({ code: 'LIMIT_REACHED' }),
    )
    expect(taskDb.select().from(tasks).where(eq(tasks.userId, target.id)).all()).toHaveLength(
      10_000,
    )
    expect(taskDb.select().from(projects).where(eq(projects.userId, target.id)).all()).toHaveLength(
      1,
    )
    expect(taskDb.select().from(labels).where(eq(labels.userId, target.id)).all()).toHaveLength(0)
  })

  it('protects formula-leading CSV text, quotes cells, and excludes account data', () => {
    const db = createTestDatabase()
    const ann = createTestUser(db)
    const bob = createTestUser(db)
    createTask(db, bob.id, { title: 'Other account secret', labels: ['hidden'] })
    createTask(db, ann.id, { title: '=1+1', notes: 'line one, line two' })
    const csv = exportTasksCsv(db, ann.id)
    expect(csv).toContain("'=1+1")
    expect(csv).toContain('"line one, line two"')
    expect(csv).not.toContain(ann.email)
    expect(csv).not.toContain('Other account secret')
    expect(JSON.stringify(exportData(db, ann.id))).not.toContain('Other account secret')
    expect(JSON.stringify(exportData(db, ann.id))).not.toContain(ann.id)
  })

  it('protects every spreadsheet trigger, including leading tab, CR, and LF', () => {
    const db = createTestDatabase()
    const ann = createTestUser(db)
    const triggers = [
      '=',
      '+',
      '-',
      '@',
      '＝',
      '＋',
      '－',
      '＠',
      ' =',
      ' +',
      '\tvalue',
      '\rvalue',
      '\nvalue',
    ]
    triggers.forEach((notes, index) => createTask(db, ann.id, { title: `Row ${index}`, notes }))
    const csv = exportTasksCsv(db, ann.id)
    for (const trigger of triggers) expect(csv).toContain(`'${trigger}`)
  })

  it('rejects duplicate source names and keeps the destination unchanged', () => {
    const db = createTestDatabase()
    const ann = createTestUser(db)
    const document = exportData(db, ann.id)
    const invalid = {
      ...document,
      projects: [...document.projects, { ...document.projects[0]!, ref: 9, name: 'inbox' }],
    }
    expect(() => importData(db, ann.id, invalid)).toThrow()
    expect(exportData(db, ann.id).projects).toHaveLength(1)
  })
})
