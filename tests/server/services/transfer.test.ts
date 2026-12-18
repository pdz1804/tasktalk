import { describe, expect, it } from 'vitest'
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

  it('protects formula-leading CSV text, quotes cells, and excludes account data', () => {
    const db = createTestDatabase()
    const ann = createTestUser(db)
    createTask(db, ann.id, { title: '=1+1', notes: 'line one, line two' })
    const csv = exportTasksCsv(db, ann.id)
    expect(csv).toContain("'=1+1")
    expect(csv).toContain('"line one, line two"')
    expect(csv).not.toContain(ann.email)
    expect(JSON.stringify(exportData(db, ann.id))).not.toContain(ann.id)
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
