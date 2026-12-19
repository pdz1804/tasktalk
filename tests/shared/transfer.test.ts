import { describe, expect, it } from 'vitest'
import { dataExportV1Schema, exportQuerySchema } from '../../src/shared/transfer.ts'

const createdAt = '2026-12-17T08:56:00.000Z'
const projects = [
  { ref: 1, name: 'Inbox', isInbox: true, createdAt },
  { ref: 2, name: 'Home', isInbox: false, createdAt },
]
const labels = [{ ref: 1, name: 'Housework', createdAt }]
const task = {
  projectRef: 1,
  labelRefs: [1],
  title: 'Water plants',
  notes: 'Use the watering can.\nStart with the ferns.',
  dueDate: '2026-12-09',
  priority: 'low',
  status: 'done',
  completedAt: createdAt,
  createdAt,
  updatedAt: createdAt,
  recurrence: { kind: 'weekly', weekdays: [1, 3] },
  recurrenceAdvanced: true,
  subtasks: [
    { title: 'Ferns', done: true },
    { title: 'Orchids', done: false },
  ],
}
const document = { formatVersion: 1, projects, labels, tasks: [task] }

describe('export query', () => {
  it('defaults to JSON and accepts either format explicitly', () => {
    expect(exportQuerySchema.parse({})).toEqual({ format: 'json' })
    expect(exportQuerySchema.parse({ format: 'json' })).toEqual({ format: 'json' })
    expect(exportQuerySchema.parse({ format: 'csv' })).toEqual({ format: 'csv' })
    expect(exportQuerySchema.safeParse({ format: 'xml' }).success).toBe(false)
  })
})

describe('portable v1 data', () => {
  it('preserves a complete export and accepts an empty account with its Inbox', () => {
    expect(dataExportV1Schema.parse(document)).toEqual(document)
    const empty = { ...document, projects: [projects[0]], labels: [], tasks: [] }
    expect(dataExportV1Schema.parse(empty)).toEqual(empty)
  })

  it('preserves an advanced flag on an open task without a rule', () => {
    const open = { ...task, status: 'open', completedAt: null, recurrence: null, dueDate: null }
    expect(dataExportV1Schema.parse({ ...document, tasks: [open] }).tasks[0]).toEqual(open)
  })

  it.each([
    ['unsupported version', { formatVersion: 2 }, ['formatVersion']],
    ['account fields', { userId: 'hidden', email: 'private@example.org' }, []],
    ['missing Inbox', { projects: [projects[1]] }, []],
    ['multiple Inbox records', { projects: [projects[0], { ...projects[1], isInbox: true }] }, []],
    ['Inbox name', { projects: [{ ...projects[0], name: 'Other' }] }, ['projects', 0, 'name']],
    [
      'duplicate project name',
      { projects: [...projects, { ref: 3, name: ' hOmE ', isInbox: false, createdAt }] },
      ['projects', 2, 'name'],
    ],
    [
      'duplicate project reference',
      { projects: [projects[0], { ...projects[1], ref: 1 }] },
      ['projects', 1, 'ref'],
    ],
    [
      'duplicate label name',
      { labels: [...labels, { ref: 2, name: ' houseWORK ', createdAt }] },
      ['labels', 1, 'name'],
    ],
    [
      'duplicate label reference',
      { labels: [...labels, { ref: 1, name: 'Plants', createdAt }] },
      ['labels', 1, 'ref'],
    ],
    ['nonpositive reference', { labels: [{ ...labels[0], ref: 0 }] }, ['labels', 0, 'ref']],
    [
      'unsafe reference',
      { labels: [{ ...labels[0], ref: Number.MAX_SAFE_INTEGER + 1 }] },
      ['labels', 0, 'ref'],
    ],
    ['project database id', { projects: [{ ...projects[0], id: 'private-id' }] }, ['projects', 0]],
    ['label count', { labels: [{ ...labels[0], openCount: 1 }] }, ['labels', 0]],
  ])('rejects %s at the file or row level', (_label, patch, path) => {
    const result = dataExportV1Schema.safeParse({ ...document, ...patch })
    expect(result.error?.issues.map((issue) => issue.path)).toContainEqual(path)
  })

  it.each([
    ['unresolved project', { projectRef: 9 }, ['projectRef']],
    ['unresolved label', { labelRefs: [9] }, ['labelRefs']],
    ['duplicate labels', { labelRefs: [1, 1] }, ['labelRefs']],
    ['six labels', { labelRefs: [1, 2, 3, 4, 5, 6] }, ['labelRefs']],
    ['open with a completion timestamp', { status: 'open' }, ['completedAt']],
    ['done without a completion timestamp', { completedAt: null }, ['completedAt']],
    ['missing required flag', { recurrenceAdvanced: undefined }, ['recurrenceAdvanced']],
    ['rule without a due date', { dueDate: null }, ['recurrence']],
    ['timestamp without milliseconds', { createdAt: '2026-12-17T08:56:00Z' }, ['createdAt']],
    [
      'timestamp with numeric offset',
      { updatedAt: '2026-12-17T08:56:00.000+00:00' },
      ['updatedAt'],
    ],
    ['invalid timestamp date', { updatedAt: '1900-02-29T08:56:00.000Z' }, ['updatedAt']],
    ['notes over the limit', { notes: 'a'.repeat(2001) }, ['notes']],
    [
      'too many subtasks',
      { subtasks: Array.from({ length: 21 }, () => ({ title: 'One', done: false })) },
      ['subtasks'],
    ],
    ['blank subtask title', { subtasks: [{ title: ' ', done: false }] }, ['subtasks', 0, 'title']],
    [
      'subtask position',
      { subtasks: [{ title: 'One', done: false, position: 1 }] },
      ['subtasks', 0],
    ],
    ['task id', { id: 'private-id' }, []],
  ])('rejects a task with %s and locates its row', (_label, patch, path) => {
    const result = dataExportV1Schema.safeParse({
      ...document,
      tasks: [task, { ...task, ...patch }],
    })
    expect(result.error?.issues.map((issue) => issue.path)).toContainEqual(['tasks', 1, ...path])
  })
})
