import { beforeEach, describe, expect, it } from 'vitest'
import { projects } from '../../../src/server/db/schema.ts'
import {
  createInbox,
  createProject,
  deleteProject,
  getInboxId,
  getProject,
  listProjects,
  renameProject,
} from '../../../src/server/services/projects.ts'
import { completeTask, createTask, getTask, listTasks } from '../../../src/server/services/tasks.ts'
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

describe('the Inbox', () => {
  it('is created by one function that the sign-up calls', () => {
    expect(listProjects(db, ann.id)).toEqual([
      expect.objectContaining({ id: ann.inboxId, name: 'Inbox', isInbox: true, openCount: 0 }),
    ])
    expect(getInboxId(db, ann.id)).toBe(ann.inboxId)
  })

  it('cannot be made twice for one person', () => {
    expect(() => createInbox(db, ann.id)).toThrow()
  })
})

describe('creating and listing projects', () => {
  it('lists the Inbox first and the rest by name, with open counts', () => {
    createProject(db, ann.id, { name: 'zebra' })
    const home = createProject(db, ann.id, { name: 'Home' })
    createTask(db, ann.id, { title: 'a', projectId: home.id })
    const done = createTask(db, ann.id, { title: 'b', projectId: home.id })
    completeTask(db, ann.id, done.id)
    expect(listProjects(db, ann.id).map((p) => [p.name, p.openCount])).toEqual([
      ['Inbox', 0],
      ['Home', 1],
      ['zebra', 0],
    ])
  })

  it('trims the name', () => {
    expect(createProject(db, ann.id, { name: '  Home  ' }).name).toBe('Home')
  })

  it('lets two people use the same name', () => {
    createProject(db, ann.id, { name: 'Home' })
    expect(createProject(db, bob.id, { name: 'Home' }).name).toBe('Home')
  })

  it.each([
    ['an empty name', ''],
    ['a blank name', '   '],
    ['a name of 61 characters', 'x'.repeat(61)],
  ])('refuses %s and changes nothing', (_label, name) => {
    const error = expectRefused(db, 'VALIDATION_ERROR', () => createProject(db, ann.id, { name }))
    expect(error.fields).toHaveProperty('name')
  })

  it('refuses a name used in another letter case, even the Inbox', () => {
    createProject(db, ann.id, { name: 'Home' })
    expectRefused(db, 'CONFLICT', () => createProject(db, ann.id, { name: 'hOME' }))
    expectRefused(db, 'CONFLICT', () => createProject(db, ann.id, { name: 'INBOX' }))
  })

  it('takes 50 projects and refuses the 51st', () => {
    for (let index = 1; index <= 50; index += 1) createProject(db, ann.id, { name: `P${index}` })
    expectRefused(db, 'LIMIT_REACHED', () => createProject(db, ann.id, { name: 'P51' }))
    expect(createProject(db, bob.id, { name: 'P1' }).name).toBe('P1')
  })
})

describe('renaming', () => {
  it('renames and keeps the case given', () => {
    const home = createProject(db, ann.id, { name: 'Home' })
    expect(renameProject(db, ann.id, home.id, { name: 'House' })).toMatchObject({ name: 'House' })
  })

  it('lets a project change only the letter case of its own name', () => {
    const home = createProject(db, ann.id, { name: 'home' })
    expect(renameProject(db, ann.id, home.id, { name: 'Home' }).name).toBe('Home')
  })

  it('refuses the Inbox, a used name, a bad name and a foreign or unknown id', () => {
    const home = createProject(db, ann.id, { name: 'Home' })
    createProject(db, ann.id, { name: 'Work' })
    const theirs = createProject(db, bob.id, { name: 'Theirs' })
    expectRefused(db, 'PROTECTED', () => renameProject(db, ann.id, ann.inboxId, { name: 'Mine' }))
    expectRefused(db, 'CONFLICT', () => renameProject(db, ann.id, home.id, { name: 'WORK' }))
    expectRefused(db, 'VALIDATION_ERROR', () => renameProject(db, ann.id, home.id, { name: '' }))
    expectRefused(db, 'NOT_FOUND', () => renameProject(db, ann.id, theirs.id, { name: 'Taken' }))
    expectRefused(db, 'NOT_FOUND', () => renameProject(db, ann.id, 'no-such-id', { name: 'Taken' }))
  })
})

describe('deleting', () => {
  it('moves every task, open and done, to the Inbox and deletes the project', () => {
    const home = createProject(db, ann.id, { name: 'Home' })
    const open = createTask(db, ann.id, { title: 'open', projectId: home.id, labels: ['x'] })
    const closed = createTask(db, ann.id, { title: 'closed', projectId: home.id })
    completeTask(db, ann.id, closed.id)
    deleteProject(db, ann.id, home.id)
    expect(listProjects(db, ann.id).map((p) => p.name)).toEqual(['Inbox'])
    expect(getTask(db, ann.id, open.id)).toMatchObject({ projectId: ann.inboxId, labels: ['x'] })
    expect(getTask(db, ann.id, closed.id)).toMatchObject({ projectId: ann.inboxId, status: 'done' })
    expect(listTasks(db, ann.id, { today: '2026-12-16', status: 'all' })).toHaveLength(2)
  })

  it('refuses the Inbox and a foreign or unknown id, leaving everything in place', () => {
    const theirs = createProject(db, bob.id, { name: 'Theirs' })
    createTask(db, bob.id, { title: 'theirs', projectId: theirs.id })
    expectRefused(db, 'PROTECTED', () => deleteProject(db, ann.id, ann.inboxId))
    expectRefused(db, 'NOT_FOUND', () => deleteProject(db, ann.id, theirs.id))
    expectRefused(db, 'NOT_FOUND', () => deleteProject(db, ann.id, 'no-such-id'))
    expect(getProject(db, bob.id, theirs.id).openCount).toBe(1)
  })

  it('does not touch the tasks of another person', () => {
    const home = createProject(db, ann.id, { name: 'Home' })
    const theirTask = createTask(db, bob.id, { title: 'theirs' })
    deleteProject(db, ann.id, home.id)
    expect(getTask(db, bob.id, theirTask.id).projectId).toBe(bob.inboxId)
  })
})

describe('a foreign id behaves like a missing one', () => {
  it('gives the same error for both', () => {
    const theirs = createProject(db, bob.id, { name: 'Theirs' })
    const foreign = expectRefused(db, 'NOT_FOUND', () => getProject(db, ann.id, theirs.id))
    const missing = expectRefused(db, 'NOT_FOUND', () => getProject(db, ann.id, 'no-such-id'))
    expect(foreign.message).toBe(missing.message)
    expect(foreign.status).toBe(404)
  })

  it('keeps the other person rows out of the list', () => {
    createProject(db, bob.id, { name: 'Theirs' })
    expect(listProjects(db, ann.id).map((p) => p.name)).toEqual(['Inbox'])
    expect(db.select().from(projects).all()).toHaveLength(3)
  })
})
