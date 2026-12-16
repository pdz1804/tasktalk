import { beforeEach, describe, expect, it } from 'vitest'
import { labels } from '../../../src/server/db/schema.ts'
import { createLabel, deleteLabel, listLabels } from '../../../src/server/services/labels.ts'
import { completeTask, createTask, getTask } from '../../../src/server/services/tasks.ts'
import type { Database } from '../../../src/server/types.ts'
import {
  createTestDatabase,
  createTestUser,
  expectRefused,
  type TestUser,
} from '../../helpers/db.ts'

let db: Database
let ann: TestUser
let bob: TestUser

beforeEach(() => {
  db = createTestDatabase()
  ann = createTestUser(db)
  bob = createTestUser(db)
})

describe('labels', () => {
  it('are listed by name with their open task counts', () => {
    createLabel(db, ann.id, { name: 'work' })
    const first = createTask(db, ann.id, { title: 'one', labels: ['Home', 'urgent'] })
    createTask(db, ann.id, { title: 'two', labels: ['home'] })
    completeTask(db, ann.id, first.id)
    expect(listLabels(db, ann.id).map((l) => [l.name, l.openCount])).toEqual([
      ['Home', 1],
      ['urgent', 0],
      ['work', 0],
    ])
  })

  it('are created from a task by name, reusing an existing label in any letter case', () => {
    createTask(db, ann.id, { title: 'one', labels: ['Home'] })
    const second = createTask(db, ann.id, { title: 'two', labels: ['HOME', 'home', 'Errand'] })
    expect(second.labels).toEqual(['Errand', 'Home'])
    expect(listLabels(db, ann.id)).toHaveLength(2)
  })

  it('can share a name between two people without sharing the label', () => {
    createLabel(db, ann.id, { name: 'home' })
    expect(createLabel(db, bob.id, { name: 'home' }).name).toBe('home')
    expect(listLabels(db, bob.id)).toHaveLength(1)
  })

  it.each([
    ['an empty name', ''],
    ['a blank name', '  '],
    ['a name of 31 characters', 'x'.repeat(31)],
  ])('refuse %s and change nothing', (_label, name) => {
    expectRefused(db, 'VALIDATION_ERROR', () => createLabel(db, ann.id, { name }))
  })

  it('refuse a duplicate in another letter case', () => {
    createLabel(db, ann.id, { name: 'Home' })
    expectRefused(db, 'CONFLICT', () => createLabel(db, ann.id, { name: 'hOMe' }))
  })

  it('stop at 100 for creating, directly and through a task', () => {
    for (let index = 1; index <= 100; index += 1) createLabel(db, ann.id, { name: `L${index}` })
    expectRefused(db, 'LIMIT_REACHED', () => createLabel(db, ann.id, { name: 'L101' }))
    expectRefused(db, 'LIMIT_REACHED', () =>
      createTask(db, ann.id, { title: 't', labels: ['L101'] }),
    )
    expect(createTask(db, ann.id, { title: 't', labels: ['l1'] }).labels).toEqual(['L1'])
    expect(db.select().from(labels).all()).toHaveLength(100)
  })
})

describe('deleting a label', () => {
  it('removes it from its tasks and deletes no task', () => {
    const task = createTask(db, ann.id, { title: 'one', labels: ['home', 'work'] })
    const home = listLabels(db, ann.id).find((l) => l.name === 'home')
    deleteLabel(db, ann.id, home?.id ?? '')
    expect(getTask(db, ann.id, task.id).labels).toEqual(['work'])
    expect(listLabels(db, ann.id).map((l) => l.name)).toEqual(['work'])
  })

  it('answers a foreign id exactly like a missing one and changes nothing', () => {
    const theirs = createLabel(db, bob.id, { name: 'theirs' })
    createTask(db, bob.id, { title: 'theirs', labels: ['theirs'] })
    const foreign = expectRefused(db, 'NOT_FOUND', () => deleteLabel(db, ann.id, theirs.id))
    const missing = expectRefused(db, 'NOT_FOUND', () => deleteLabel(db, ann.id, 'no-such-id'))
    expect(foreign.message).toBe(missing.message)
    expect(listLabels(db, bob.id)[0]).toMatchObject({ name: 'theirs', openCount: 1 })
  })
})
