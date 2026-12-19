import { beforeEach, describe, expect, it } from 'vitest'
import { count, eq } from 'drizzle-orm'
import { subtasks, tasks } from '../../../src/server/db/schema.ts'
import { listLabels } from '../../../src/server/services/labels.ts'
import { createProject, deleteProject } from '../../../src/server/services/projects.ts'
import {
  completeTask,
  bulkUpdateTasks,
  createSubtask,
  createTask,
  deleteSubtask,
  deleteTask,
  getTask,
  listTasks,
  reopenTask,
  taskCounts,
  listSubtasks,
  updateSubtask,
  updateTask,
} from '../../../src/server/services/tasks.ts'
import type { Database } from '../../../src/server/types.ts'
import type { CreateTaskInput, UpdateTaskInput } from '../../../src/shared/tasks.ts'
import {
  createTestDatabase,
  createTestUser,
  expectRefused,
  type TestUser,
} from '../../helpers/db.ts'

const today = '2026-12-16'

function fillToTaskCap(userId: string, projectId: string): void {
  const existing =
    db.select({ value: count() }).from(tasks).where(eq(tasks.userId, userId)).get()?.value ?? 0
  const insert = db.$client.prepare(
    "insert into tasks (id, user_id, project_id, title, priority, status, created_at, updated_at) values (?, ?, ?, 'Filler', 'medium', 'open', '2026-12-16T00:00:00.000Z', '2026-12-16T00:00:00.000Z')",
  )
  const insertMany = db.$client.transaction(() => {
    for (let index = existing; index < 10_000; index += 1)
      insert.run(`cap-${userId}-${index}`, userId, projectId)
  })
  insertMany()
}

let db: Database
let ann: TestUser
let bob: TestUser

beforeEach(() => {
  db = createTestDatabase()
  ann = createTestUser(db)
  bob = createTestUser(db)
})

describe('task checklist items', () => {
  it('adds in order, updates, deletes and compacts positions', () => {
    const task = createTask(db, ann.id, { title: 'Checklist task' })
    const first = createSubtask(db, ann.id, task.id, { title: ' First ' })
    const second = createSubtask(db, ann.id, task.id, { title: 'Second' })
    expect(first.position).toBe(1)
    expect(updateSubtask(db, ann.id, task.id, first.id, { done: true }).done).toBe(true)
    deleteSubtask(db, ann.id, task.id, first.id)
    expect(listSubtasks(db, ann.id, task.id)).toEqual([{ ...second, position: 1 }])
  })

  it('does not reveal a foreign task', () => {
    const task = createTask(db, ann.id, { title: 'Private' })
    expect(() => createSubtask(db, bob.id, task.id, { title: 'Secret' })).toThrow()
  })

  it('enforces the item cap and scopes list, update, and delete to the task owner and parent', () => {
    const task = createTask(db, ann.id, { title: 'Checklist' })
    const otherTask = createTask(db, ann.id, { title: 'Other checklist' })
    let itemId = ''
    for (let index = 0; index < 20; index += 1) {
      const item = createSubtask(db, ann.id, task.id, { title: `Item ${index + 1}` })
      if (index === 0) itemId = item.id
    }
    expectRefused(db, 'LIMIT_REACHED', () =>
      createSubtask(db, ann.id, task.id, { title: 'Too many' }),
    )
    expect(() => listSubtasks(db, bob.id, task.id)).toThrow()
    expect(() => updateSubtask(db, bob.id, task.id, itemId, { done: true })).toThrow()
    expect(() => deleteSubtask(db, bob.id, task.id, itemId)).toThrow()
    expect(() => updateSubtask(db, ann.id, otherTask.id, itemId, { done: true })).toThrow()
    expect(() => deleteSubtask(db, ann.id, otherTask.id, itemId)).toThrow()
    expect(listSubtasks(db, ann.id, task.id)).toHaveLength(20)
  })
})

describe('bulk task changes', () => {
  it('updates a selected set atomically across supported actions', () => {
    const one = createTask(db, ann.id, { title: 'One' })
    const two = createTask(db, ann.id, { title: 'Two' })
    const project = createProject(db, ann.id, { name: 'Target' })
    bulkUpdateTasks(db, ann.id, {
      action: 'setPriority',
      taskIds: [one.id, two.id],
      priority: 'urgent',
    })
    expect(listTasks(db, ann.id, { today, status: 'all' }).map((task) => task.priority)).toEqual([
      'urgent',
      'urgent',
    ])
    bulkUpdateTasks(db, ann.id, {
      action: 'move',
      taskIds: [one.id, two.id],
      projectId: project.id,
    })
    bulkUpdateTasks(db, ann.id, { action: 'setDueDate', taskIds: [one.id, two.id], dueDate: today })
    bulkUpdateTasks(db, ann.id, { action: 'complete', taskIds: [one.id, two.id] })
    expect([getTask(db, ann.id, one.id).status, getTask(db, ann.id, two.id).status]).toEqual([
      'done',
      'done',
    ])
    bulkUpdateTasks(db, ann.id, { action: 'reopen', taskIds: [one.id, two.id] })
    expect(getTask(db, ann.id, one.id).status).toBe('open')
    bulkUpdateTasks(db, ann.id, { action: 'delete', taskIds: [one.id, two.id] })
    expect(() => getTask(db, ann.id, one.id)).toThrow()
  })

  it('rejects duplicate ids and a mixed foreign selection without modifying rows', () => {
    const owned = createTask(db, ann.id, { title: 'Owned' })
    const foreign = createTask(db, bob.id, { title: 'Foreign' })
    expectRefused(db, 'VALIDATION_ERROR', () =>
      bulkUpdateTasks(db, ann.id, { action: 'delete', taskIds: [owned.id, owned.id] }),
    )
    expectRefused(db, 'NOT_FOUND', () =>
      bulkUpdateTasks(db, ann.id, { action: 'delete', taskIds: [owned.id, foreign.id] }),
    )
    expect(getTask(db, ann.id, owned.id).title).toBe('Owned')
  })

  it('refuses a foreign target project and clears recurrence when the date is cleared', () => {
    const task = createTask(db, ann.id, {
      title: 'Repeat',
      dueDate: today,
      recurrence: { kind: 'daily' },
    })
    const foreignProject = createProject(db, bob.id, { name: 'Private' })
    expectRefused(db, 'NOT_FOUND', () =>
      bulkUpdateTasks(db, ann.id, {
        action: 'move',
        taskIds: [task.id],
        projectId: foreignProject.id,
      }),
    )
    bulkUpdateTasks(db, ann.id, { action: 'setDueDate', taskIds: [task.id], dueDate: null })
    expect(getTask(db, ann.id, task.id).recurrence).toBeNull()
  })

  it('does not update an already-open task during bulk reopen', () => {
    const open = createTask(db, ann.id, { title: 'Already open' })
    const done = createTask(db, ann.id, { title: 'Done' })
    db.update(tasks)
      .set({ updatedAt: '2020-01-01T00:00:00.000Z' })
      .where(eq(tasks.id, open.id))
      .run()
    completeTask(db, ann.id, done.id)
    bulkUpdateTasks(db, ann.id, { action: 'reopen', taskIds: [open.id, done.id] })
    expect(getTask(db, ann.id, open.id).updatedAt).toBe('2020-01-01T00:00:00.000Z')
    expect(getTask(db, ann.id, done.id).status).toBe('open')
  })
})

const titles = (list: { title: string }[]) => list.map((task) => task.title)

describe('creating a task', () => {
  it('needs only a title: Inbox, medium, open, no date, no labels', () => {
    const task = createTask(db, ann.id, { title: '  Pay rent  ' })
    expect(task).toMatchObject({
      title: 'Pay rent',
      projectId: ann.inboxId,
      projectName: 'Inbox',
      notes: null,
      dueDate: null,
      priority: 'medium',
      status: 'open',
      completedAt: null,
      labels: [],
    })
    expect(getTask(db, ann.id, task.id)).toEqual(task)
  })

  it('keeps every optional field', () => {
    const home = createProject(db, ann.id, { name: 'Home' })
    const task = createTask(db, ann.id, {
      title: 'Fix tap',
      notes: 'Call the plumber',
      dueDate: '2026-12-20',
      priority: 'urgent',
      projectId: home.id,
      labels: ['b-label', 'A-label'],
    })
    expect(task).toMatchObject({
      notes: 'Call the plumber',
      dueDate: '2026-12-20',
      priority: 'urgent',
      projectName: 'Home',
      labels: ['A-label', 'b-label'],
    })
  })

  it('stores hostile text unchanged', () => {
    const title = "<img src=x onerror=alert(1)> '; drop table tasks; --"
    expect(createTask(db, ann.id, { title }).title).toBe(title)
    expect(listTasks(db, ann.id, { today })).toHaveLength(1)
  })

  const bad: [string, Partial<CreateTaskInput>][] = [
    ['an empty title', { title: '' }],
    ['a title of 201 characters', { title: 'x'.repeat(201) }],
    ['notes over 2000 characters', { notes: 'x'.repeat(2001) }],
    ['the date 2026-02-30', { dueDate: '2026-02-30' }],
    ['the date tomorrow', { dueDate: 'tomorrow' }],
    ['the date 2026-1-1', { dueDate: '2026-1-1' }],
    ['the priority critical', { priority: 'critical' as never }],
    ['six labels', { labels: ['a', 'b', 'c', 'd', 'e', 'f'] }],
    ['a label of 31 characters', { labels: ['x'.repeat(31)] }],
  ]
  it.each(bad)('refuses %s and changes nothing', (_name, patch) => {
    createTask(db, ann.id, { title: 'existing' })
    expectRefused(db, 'VALIDATION_ERROR', () => createTask(db, ann.id, { title: 'ok', ...patch }))
  })

  it('refuses the project of another person like an unknown one, and adds no label', () => {
    const theirs = createProject(db, bob.id, { name: 'Theirs' })
    const foreign = expectRefused(db, 'NOT_FOUND', () =>
      createTask(db, ann.id, { title: 'x', projectId: theirs.id, labels: ['new'] }),
    )
    const missing = expectRefused(db, 'NOT_FOUND', () =>
      createTask(db, ann.id, { title: 'x', projectId: 'no-such-id', labels: ['new'] }),
    )
    expect(foreign.message).toBe(missing.message)
    expect(listLabels(db, ann.id)).toEqual([])
  })

  it('refuses the 10,001st task when 10,000 rows were written directly', () => {
    db.$client
      .prepare(
        `with recursive n(i) as (select 1 union all select i + 1 from n where i < 10000)
         insert into tasks (id, user_id, project_id, title, created_at, updated_at)
         select 'bulk-' || i, ?, ?, 't' || i, ?, ? from n`,
      )
      .run(ann.id, ann.inboxId, '2026-12-16T00:00:00.000Z', '2026-12-16T00:00:00.000Z')
    expectRefused(db, 'LIMIT_REACHED', () => createTask(db, ann.id, { title: 'one too many' }))
    expect(createTask(db, bob.id, { title: 'bob is fine' }).title).toBe('bob is fine')
  })
})

describe('updating a task', () => {
  let id: string
  beforeEach(() => {
    id = createTask(db, ann.id, {
      title: 'Old',
      notes: 'some notes',
      dueDate: '2026-12-20',
      priority: 'low',
      labels: ['one', 'two'],
    }).id
  })

  it('changes only what is given', () => {
    const task = updateTask(db, ann.id, id, { title: 'New', priority: 'high' })
    expect(task).toMatchObject({
      title: 'New',
      priority: 'high',
      notes: 'some notes',
      dueDate: '2026-12-20',
      labels: ['one', 'two'],
    })
  })

  it('rejects adding recurrence to an existing task with no due date', () => {
    const task = createTask(db, ann.id, { title: 'Undated task' })
    expectRefused(db, 'VALIDATION_ERROR', () =>
      updateTask(db, ann.id, task.id, { recurrence: { kind: 'daily' } }),
    )
    expect(getTask(db, ann.id, task.id)).toMatchObject({ dueDate: null, recurrence: null })
  })

  it('clears the due date and the notes with null', () => {
    expect(updateTask(db, ann.id, id, { dueDate: null, notes: null })).toMatchObject({
      dueDate: null,
      notes: null,
    })
  })

  it('moves the task to another project', () => {
    const home = createProject(db, ann.id, { name: 'Home' })
    expect(updateTask(db, ann.id, id, { projectId: home.id })).toMatchObject({
      projectId: home.id,
      projectName: 'Home',
    })
  })

  it('replaces the labels, and an empty list removes them all', () => {
    expect(updateTask(db, ann.id, id, { labels: ['TWO', 'three'] }).labels).toEqual([
      'three',
      'two',
    ])
    expect(updateTask(db, ann.id, id, { labels: [] }).labels).toEqual([])
  })

  it('moves the update time and keeps the creation time', () => {
    const before = getTask(db, ann.id, id)
    const after = updateTask(db, ann.id, id, { title: 'Newer' })
    expect(after.createdAt).toBe(before.createdAt)
    expect(after.updatedAt >= before.updatedAt).toBe(true)
  })

  const bad: [string, UpdateTaskInput][] = [
    ['an empty update', {}],
    ['an empty title', { title: '' }],
    ['a title of 201 characters', { title: 'x'.repeat(201) }],
    ['bad notes', { notes: 'x'.repeat(2001) }],
    ['the date 2026-02-30', { dueDate: '2026-02-30' }],
    ['the priority critical', { priority: 'critical' as never }],
    ['six labels', { labels: ['a', 'b', 'c', 'd', 'e', 'f'] }],
  ]
  it.each(bad)('refuses %s and keeps every old value', (_name, patch) => {
    expectRefused(db, 'VALIDATION_ERROR', () => updateTask(db, ann.id, id, { ...patch }))
  })

  it('refuses a good change together with a bad one as a whole', () => {
    expectRefused(db, 'VALIDATION_ERROR', () =>
      updateTask(db, ann.id, id, { title: 'Changed', dueDate: 'soon' }),
    )
    expect(getTask(db, ann.id, id).title).toBe('Old')
  })

  it('refuses a foreign or unknown task, and a foreign project, the same way', () => {
    const theirs = createTask(db, bob.id, { title: 'theirs' })
    const theirProject = createProject(db, bob.id, { name: 'Theirs' })
    const foreign = expectRefused(db, 'NOT_FOUND', () =>
      updateTask(db, ann.id, theirs.id, { title: 'mine' }),
    )
    const missing = expectRefused(db, 'NOT_FOUND', () =>
      updateTask(db, ann.id, 'no-such-id', { title: 'mine' }),
    )
    expect(foreign.message).toBe(missing.message)
    expectRefused(db, 'NOT_FOUND', () =>
      updateTask(db, ann.id, id, { title: 'x', projectId: theirProject.id }),
    )
    expectRefused(db, 'NOT_FOUND', () =>
      updateTask(db, ann.id, id, { projectId: 'no-such-id', labels: ['fresh'] }),
    )
    expect(getTask(db, bob.id, theirs.id).title).toBe('theirs')
  })

  it('refuses a new label over the 100 label limit and keeps the old labels', () => {
    for (let index = 0; index < 98; index += 1) {
      createTask(db, ann.id, { title: `t${index}`, labels: [`L${index}`] })
    }
    expectRefused(db, 'LIMIT_REACHED', () =>
      updateTask(db, ann.id, id, { labels: ['x1', 'x2', 'x3'] }),
    )
    expect(getTask(db, ann.id, id).labels).toEqual(['one', 'two'])
  })
})

describe('completing and reopening', () => {
  it('completes with a time, reopens clearing it', () => {
    const { id } = createTask(db, ann.id, { title: 'a' })
    const done = completeTask(db, ann.id, id)
    expect(done.status).toBe('done')
    expect(done.completedAt).toEqual(expect.any(String))
    const open = reopenTask(db, ann.id, id)
    expect(open).toMatchObject({ status: 'open', completedAt: null })
  })

  it('does nothing and raises nothing for a done task completed again or an open one reopened', () => {
    const { id } = createTask(db, ann.id, { title: 'a' })
    expect(reopenTask(db, ann.id, id).updatedAt).toBe(getTask(db, ann.id, id).updatedAt)
    const first = completeTask(db, ann.id, id)
    expect(completeTask(db, ann.id, id)).toEqual(first)
  })

  it('answers a foreign id like a missing one', () => {
    const theirs = createTask(db, bob.id, { title: 'theirs' })
    expectRefused(db, 'NOT_FOUND', () => completeTask(db, ann.id, theirs.id))
    expectRefused(db, 'NOT_FOUND', () => reopenTask(db, ann.id, theirs.id))
    expectRefused(db, 'NOT_FOUND', () => completeTask(db, ann.id, 'no-such-id'))
  })

  it('creates one repeating successor with fresh unchecked checklist items', () => {
    const task = createTask(db, ann.id, {
      title: 'Weekly review',
      dueDate: '2026-12-16',
      recurrence: { kind: 'weekly', weekdays: [1, 3] },
    })
    createSubtask(db, ann.id, task.id, { title: 'Review notes' })
    completeTask(db, ann.id, task.id)
    completeTask(db, ann.id, task.id)
    const all = listTasks(db, ann.id, { today, status: 'all' })
    expect(all).toHaveLength(2)
    expect(all.find(({ status }) => status === 'done')).toMatchObject({
      id: task.id,
      status: 'done',
      doneSubtaskCount: 0,
    })
    const successor = all.find(({ id }) => id !== task.id)
    expect(successor).toMatchObject({
      dueDate: '2026-12-21',
      status: 'open',
      recurrence: { kind: 'weekly', weekdays: [1, 3] },
      subtaskCount: 1,
      doneSubtaskCount: 0,
    })
  })

  it('does not create another successor after reopen and recurrence edits or clearing', () => {
    const task = createTask(db, ann.id, {
      title: 'Repeat once',
      dueDate: '2026-12-16',
      recurrence: { kind: 'daily' },
    })
    completeTask(db, ann.id, task.id)
    reopenTask(db, ann.id, task.id)
    updateTask(db, ann.id, task.id, { recurrence: { kind: 'monthly', day: 31 } })
    completeTask(db, ann.id, task.id)
    expect(listTasks(db, ann.id, { today, status: 'all' })).toHaveLength(2)
  })

  it('does not create another successor after the recurrence is cleared on reopen', () => {
    const task = createTask(db, ann.id, {
      title: 'Stop repeating',
      dueDate: '2026-12-16',
      recurrence: { kind: 'daily' },
    })
    completeTask(db, ann.id, task.id)
    reopenTask(db, ann.id, task.id)
    updateTask(db, ann.id, task.id, { recurrence: null })
    completeTask(db, ann.id, task.id)
    expect(listTasks(db, ann.id, { today, status: 'all' })).toHaveLength(2)
  })

  it('does not create another successor after reopen and re-adding a recurrence rule', () => {
    const task = createTask(db, ann.id, {
      title: 'Re-add recurrence',
      dueDate: '2026-12-16',
      recurrence: { kind: 'daily' },
    })
    completeTask(db, ann.id, task.id)
    reopenTask(db, ann.id, task.id)
    updateTask(db, ann.id, task.id, { recurrence: { kind: 'daily' } })
    completeTask(db, ann.id, task.id)
    expect(listTasks(db, ann.id, { today, status: 'all' })).toHaveLength(2)
  })

  it('completes a last supported date without a successor and remembers advancement', () => {
    const task = createTask(db, ann.id, {
      title: 'Last day',
      dueDate: '2100-12-31',
      recurrence: { kind: 'daily' },
    })
    completeTask(db, ann.id, task.id)
    reopenTask(db, ann.id, task.id)
    updateTask(db, ann.id, task.id, { dueDate: '2026-12-16', recurrence: { kind: 'daily' } })
    completeTask(db, ann.id, task.id)
    expect(listTasks(db, ann.id, { today, status: 'all' })).toHaveLength(1)
  })

  it('rolls a single recurring completion back at the task cap', () => {
    const task = createTask(db, ann.id, {
      title: 'At capacity',
      dueDate: today,
      recurrence: { kind: 'daily' },
    })
    fillToTaskCap(ann.id, ann.inboxId)
    expectRefused(db, 'LIMIT_REACHED', () => completeTask(db, ann.id, task.id))
    expect(getTask(db, ann.id, task.id).status).toBe('open')
  })

  it('rolls a bulk recurring completion back at the task cap', () => {
    const first = createTask(db, ann.id, {
      title: 'First at cap',
      dueDate: today,
      recurrence: { kind: 'daily' },
    })
    const second = createTask(db, ann.id, {
      title: 'Second at cap',
      dueDate: today,
      recurrence: { kind: 'daily' },
    })
    fillToTaskCap(ann.id, ann.inboxId)
    expectRefused(db, 'LIMIT_REACHED', () =>
      bulkUpdateTasks(db, ann.id, { action: 'complete', taskIds: [first.id, second.id] }),
    )
    expect(getTask(db, ann.id, first.id).status).toBe('open')
    expect(getTask(db, ann.id, second.id).status).toBe('open')
    expect(
      db.select({ value: count() }).from(tasks).where(eq(tasks.userId, ann.id)).get()?.value,
    ).toBe(10_000)
  })
})

describe('deleting a task', () => {
  it('removes it from every view and its label links, and keeps the labels', () => {
    const { id } = createTask(db, ann.id, { title: 'a', labels: ['x'] })
    createSubtask(db, ann.id, id, { title: 'Child' })
    deleteTask(db, ann.id, id)
    expect(listTasks(db, ann.id, { today, status: 'all' })).toEqual([])
    expect(db.select().from(subtasks).all()).toEqual([])
    expect(listLabels(db, ann.id).map((l) => l.name)).toEqual(['x'])
  })

  it('refuses a task already deleted, a foreign one and an unknown one', () => {
    const mine = createTask(db, ann.id, { title: 'a' })
    const theirs = createTask(db, bob.id, { title: 'theirs' })
    deleteTask(db, ann.id, mine.id)
    expectRefused(db, 'NOT_FOUND', () => deleteTask(db, ann.id, mine.id))
    expectRefused(db, 'NOT_FOUND', () => deleteTask(db, ann.id, theirs.id))
    expectRefused(db, 'NOT_FOUND', () => deleteTask(db, ann.id, 'no-such-id'))
  })
})

describe('listing by view', () => {
  beforeEach(() => {
    const home = createProject(db, ann.id, { name: 'Home' })
    const seed = (title: string, rest: Partial<CreateTaskInput> = {}) =>
      createTask(db, ann.id, { title, ...rest })
    seed('late', { dueDate: '2026-12-10', projectId: home.id })
    seed('now', { dueDate: today })
    seed('tomorrow', { dueDate: '2026-12-17' })
    seed('far', { dueDate: '2027-02-01', projectId: home.id, labels: ['Errand'] })
    seed('undated')
    const done = seed('finished', { dueDate: today })
    completeTask(db, ann.id, done.id)
  })

  it('Inbox: open tasks of the Inbox', () => {
    expect(titles(listTasks(db, ann.id, { view: 'inbox', today }))).toEqual([
      'now',
      'tomorrow',
      'undated',
    ])
  })

  it('Today: open tasks due today or earlier, in any project', () => {
    expect(titles(listTasks(db, ann.id, { view: 'today', today }))).toEqual(['late', 'now'])
  })

  it('Upcoming: open tasks due after today', () => {
    expect(titles(listTasks(db, ann.id, { view: 'upcoming', today }))).toEqual(['tomorrow', 'far'])
  })

  it('a project: its open tasks; a label: its open tasks, found in any letter case', () => {
    const home =
      db
        .select()
        .from(tasks)
        .all()
        .find((t) => t.title === 'late')?.projectId ?? ''
    expect(titles(listTasks(db, ann.id, { view: 'project', projectId: home, today }))).toEqual([
      'late',
      'far',
    ])
    expect(titles(listTasks(db, ann.id, { view: 'label', label: 'eRRand', today }))).toEqual([
      'far',
    ])
    expect(listTasks(db, ann.id, { view: 'label', label: 'unknown', today })).toEqual([])
  })

  it('sorts by due date with no date last, then priority urgent first, then title', () => {
    createTask(db, ann.id, { title: 'b second', dueDate: today, priority: 'low' })
    createTask(db, ann.id, { title: 'A first', dueDate: today, priority: 'urgent' })
    createTask(db, ann.id, { title: 'c', dueDate: today, priority: 'low' })
    createTask(db, ann.id, { title: 'a', dueDate: today, priority: 'low' })
    expect(titles(listTasks(db, ann.id, { view: 'today', today }))).toEqual([
      'late',
      'A first',
      'now',
      'a',
      'b second',
      'c',
    ])
  })

  it('a status other than open overrides the open-only rule of a view', () => {
    expect(titles(listTasks(db, ann.id, { view: 'today', today, status: 'done' }))).toEqual([
      'finished',
    ])
    expect(titles(listTasks(db, ann.id, { view: 'today', today, status: 'all' }))).toEqual([
      'late',
      'finished',
      'now',
    ])
    expect(titles(listTasks(db, ann.id, { today, status: 'done' }))).toEqual(['finished'])
  })

  it('combines filters: priority, due range, limit', () => {
    createTask(db, ann.id, { title: 'big', dueDate: '2026-12-18', priority: 'high' })
    expect(titles(listTasks(db, ann.id, { today, priority: 'high' }))).toEqual(['big'])
    expect(
      titles(listTasks(db, ann.id, { today, dueFrom: '2026-12-16', dueTo: '2026-12-17' })),
    ).toEqual(['now', 'tomorrow'])
    expect(titles(listTasks(db, ann.id, { today, limit: 2 }))).toEqual(['late', 'now'])
  })

  it('gives every task its project name and its labels', () => {
    const far = listTasks(db, ann.id, { today }).find((t) => t.title === 'far')
    expect(far).toMatchObject({ projectName: 'Home', labels: ['Errand'] })
  })

  it('refuses a bad query and changes nothing', () => {
    const query = (value: object) => () => listTasks(db, ann.id, value as never)
    expectRefused(db, 'VALIDATION_ERROR', query({ today, view: 'someday' }))
    expectRefused(db, 'VALIDATION_ERROR', query({ today, view: 'project' }))
    expectRefused(db, 'VALIDATION_ERROR', query({ today, view: 'label' }))
    expectRefused(db, 'VALIDATION_ERROR', query({ today, status: 'maybe' }))
    expectRefused(db, 'VALIDATION_ERROR', query({ today, q: 'x'.repeat(101) }))
    expectRefused(db, 'VALIDATION_ERROR', query({}))
    expectRefused(db, 'VALIDATION_ERROR', query({ today: '16-12-2026' }))
  })

  it('answers 404 for an unknown or foreign project, never an empty list', () => {
    const theirs = createProject(db, bob.id, { name: 'Theirs' })
    expectRefused(db, 'NOT_FOUND', () =>
      listTasks(db, ann.id, { view: 'project', projectId: theirs.id, today }),
    )
    expectRefused(db, 'NOT_FOUND', () => listTasks(db, ann.id, { projectId: 'no-such-id', today }))
  })
})

describe('searching', () => {
  it('finds words in the title or the notes, ignoring letter case, and combines with filters', () => {
    createTask(db, ann.id, { title: 'Buy MILK', priority: 'high' })
    createTask(db, ann.id, { title: 'Tidy', notes: 'then buy milk again' })
    createTask(db, ann.id, { title: 'Walk' })
    expect(titles(listTasks(db, ann.id, { today, q: 'milk' }))).toEqual(['Buy MILK', 'Tidy'])
    expect(titles(listTasks(db, ann.id, { today, q: 'MiLk', priority: 'high' }))).toEqual([
      'Buy MILK',
    ])
    expect(listTasks(db, ann.id, { today, q: 'nothing like this' })).toEqual([])
  })

  it('ignores letter case beyond ASCII, and treats % _ and quotes as plain text', () => {
    createTask(db, ann.id, { title: 'Ăn PHỞ ở quán' })
    createTask(db, ann.id, { title: '100% sure_thing' })
    createTask(db, ann.id, { title: "it's here" })
    expect(titles(listTasks(db, ann.id, { today, q: 'phở' }))).toEqual(['Ăn PHỞ ở quán'])
    expect(titles(listTasks(db, ann.id, { today, q: '100%' }))).toEqual(['100% sure_thing'])
    expect(titles(listTasks(db, ann.id, { today, q: '%' }))).toEqual(['100% sure_thing'])
    expect(titles(listTasks(db, ann.id, { today, q: "it's" }))).toEqual(["it's here"])
  })

  it('treats a blank search as no search', () => {
    createTask(db, ann.id, { title: 'one' })
    expect(listTasks(db, ann.id, { today, q: '   ' })).toHaveLength(1)
  })
})

describe('counts for the sidebar', () => {
  it('counts open tasks of the Inbox, due today or earlier, and due later', () => {
    const home = createProject(db, ann.id, { name: 'Home' })
    createTask(db, ann.id, { title: 'a', dueDate: '2026-12-01' })
    createTask(db, ann.id, { title: 'b', dueDate: today, projectId: home.id })
    createTask(db, ann.id, { title: 'c', dueDate: '2026-12-30' })
    createTask(db, ann.id, { title: 'd' })
    const done = createTask(db, ann.id, { title: 'e', dueDate: today })
    completeTask(db, ann.id, done.id)
    expect(taskCounts(db, ann.id, { today })).toEqual({
      inbox: 3,
      today: 2,
      upcoming: 1,
      doneToday: 0,
    })
  })

  it('is zero for a new person, and refuses a missing or bad today', () => {
    expect(taskCounts(db, ann.id, { today })).toEqual({
      inbox: 0,
      today: 0,
      upcoming: 0,
      doneToday: 0,
    })
    expectRefused(db, 'VALIDATION_ERROR', () => taskCounts(db, ann.id, {} as never))
    expectRefused(db, 'VALIDATION_ERROR', () => taskCounts(db, ann.id, { today: 'soon' }))
    expectRefused(db, 'VALIDATION_ERROR', () =>
      taskCounts(db, ann.id, { today, timeZone: 'Mars/Olympus' }),
    )
  })

  it('counts completions on the requested browser day across a DST boundary', () => {
    const beforeTransition = createTask(db, ann.id, { title: 'Before transition' })
    const afterTransition = createTask(db, ann.id, { title: 'After transition' })
    db.update(tasks)
      .set({ status: 'done', completedAt: '2026-03-08T04:30:00.000Z' })
      .where(eq(tasks.id, beforeTransition.id))
      .run()
    db.update(tasks)
      .set({ status: 'done', completedAt: '2026-03-08T07:30:00.000Z' })
      .where(eq(tasks.id, afterTransition.id))
      .run()
    expect(
      taskCounts(db, ann.id, { today: '2026-03-07', timeZone: 'America/New_York' }).doneToday,
    ).toBe(1)
    expect(taskCounts(db, ann.id, { today: '2026-03-07', timeZone: 'UTC' }).doneToday).toBe(0)
    expect(taskCounts(db, ann.id, { today: '2026-03-08' }).doneToday).toBe(2)
    expect(
      taskCounts(db, ann.id, { today: '2026-03-08', timeZone: 'America/New_York' }).doneToday,
    ).toBe(1)
  })
})

describe('two people', () => {
  it('never see each other in a list, a search, a label view or the counts', () => {
    createTask(db, bob.id, { title: 'secret milk', dueDate: today, labels: ['shared'] })
    createTask(db, ann.id, { title: 'my milk', dueDate: today, labels: ['shared'] })
    expect(titles(listTasks(db, ann.id, { today, status: 'all' }))).toEqual(['my milk'])
    expect(titles(listTasks(db, ann.id, { today, q: 'milk' }))).toEqual(['my milk'])
    expect(titles(listTasks(db, ann.id, { today, view: 'label', label: 'shared' }))).toEqual([
      'my milk',
    ])
    expect(titles(listTasks(db, ann.id, { today, view: 'today' }))).toEqual(['my milk'])
    expect(taskCounts(db, ann.id, { today })).toEqual({
      inbox: 1,
      today: 1,
      upcoming: 0,
      doneToday: 0,
    })
  })

  it('cannot reach each other by task id in any function', () => {
    const theirs = createTask(db, bob.id, { title: 'theirs' })
    expectRefused(db, 'NOT_FOUND', () => getTask(db, ann.id, theirs.id))
    expect(getTask(db, bob.id, theirs.id).title).toBe('theirs')
  })

  it('deleting a project of one does not move the tasks of the other', () => {
    const shared = createProject(db, ann.id, { name: 'Same' })
    const bobShared = createProject(db, bob.id, { name: 'Same' })
    const bobTask = createTask(db, bob.id, { title: 'b', projectId: bobShared.id })
    deleteProject(db, ann.id, shared.id)
    expect(getTask(db, bob.id, bobTask.id).projectId).toBe(bobShared.id)
  })
})
