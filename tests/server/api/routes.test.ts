import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Label } from '../../../src/shared/labels.ts'
import type { Task } from '../../../src/shared/tasks.ts'
import { closeDatabase, snapshot } from '../../helpers/db.ts'
import { TODAY, expectError, setup, signUp } from './helpers.ts'

let t: ReturnType<typeof setup>
let ann: Awaited<ReturnType<typeof signUp>>

beforeEach(async () => {
  t = setup()
  ann = await signUp(t.app, 'ann@example.com')
})
afterEach(() => {
  expect(t.logged).toEqual([])
  closeDatabase(t.database)
})

const inbox = async () => (await ann.projects()).find((project) => project.isInbox)!

describe('projects', () => {
  it('creates, lists, renames and deletes, moving the tasks to the Inbox', async () => {
    const home = await ann.createProject('Home')
    await ann.createTask({ title: 'Water the herbs', projectId: home.id })
    expect((await ann.projects()).map((p) => [p.name, p.openCount])).toEqual([
      ['Inbox', 0],
      ['Home', 1],
    ])

    const renamed = await ann.send('PATCH', `/projects/${home.id}`, { body: { name: 'House' } })
    expect(renamed.status).toBe(200)
    expect(await renamed.json()).toMatchObject({ id: home.id, name: 'House' })

    const removed = await ann.send('DELETE', `/projects/${home.id}`)
    expect(removed.status).toBe(204)
    expect(await removed.text()).toBe('')
    expect((await ann.projects()).map((p) => [p.name, p.openCount])).toEqual([['Inbox', 1]])
  })

  it('refuses a bad name, a used name, the Inbox and an unknown id', async () => {
    await ann.createProject('Home')
    const inboxId = (await inbox()).id
    const before = snapshot(t.database)
    const post = (body: unknown) => ann.send('POST', '/projects', { body })

    const empty = await expectError(await post({ name: ' ' }), 400, 'VALIDATION_ERROR')
    expect(empty.fields).toHaveProperty('name')
    await expectError(await post({ name: 'a'.repeat(61) }), 400, 'VALIDATION_ERROR')
    await expectError(await post(null), 400, 'VALIDATION_ERROR')
    await expectError(await post({ name: 'HOME' }), 409, 'CONFLICT')
    const rename = { body: { name: 'Other' } }
    await expectError(await ann.send('PATCH', `/projects/${inboxId}`, rename), 403, 'PROTECTED')
    await expectError(await ann.send('DELETE', `/projects/${inboxId}`), 403, 'PROTECTED')
    await expectError(await ann.send('PATCH', '/projects/nope', rename), 404, 'NOT_FOUND')
    await expectError(await ann.send('DELETE', '/projects/nope'), 404, 'NOT_FOUND')
    expect(snapshot(t.database)).toEqual(before)
  })

  it('refuses a bad or used name on rename', async () => {
    await ann.createProject('Home')
    const work = await ann.createProject('Work')
    const before = snapshot(t.database)
    const rename = (name: string) => ann.send('PATCH', `/projects/${work.id}`, { body: { name } })

    await expectError(await rename(''), 400, 'VALIDATION_ERROR')
    await expectError(await rename('a'.repeat(61)), 400, 'VALIDATION_ERROR')
    await expectError(await rename('home'), 409, 'CONFLICT')
    expect(snapshot(t.database)).toEqual(before)
  })

  it('refuses the 51st project', async () => {
    for (let n = 1; n <= 50; n += 1) await ann.createProject(`Project ${n}`)
    const response = await ann.send('POST', '/projects', { body: { name: 'One more' } })
    await expectError(response, 409, 'LIMIT_REACHED')
  })
})

describe('tasks', () => {
  it('creates, reads, changes, completes, reopens and deletes', async () => {
    const created = await ann.createTask({
      title: '  Pay rent ',
      dueDate: TODAY,
      labels: ['money'],
    })
    expect(created).toMatchObject({
      title: 'Pay rent',
      priority: 'medium',
      status: 'open',
      projectName: 'Inbox',
      labels: ['money'],
    })
    const url = `/tasks/${created.id}`
    expect(await (await ann.send('GET', url)).json()).toEqual(created)

    const changed = await ann.send('PATCH', url, {
      body: { priority: 'high', dueDate: null, labels: [], userId: 'someone-else' },
    })
    expect(changed.status).toBe(200)
    expect(await changed.json()).toMatchObject({ priority: 'high', dueDate: null, labels: [] })

    for (const [action, status] of [
      ['complete', 'done'],
      ['complete', 'done'],
      ['reopen', 'open'],
      ['reopen', 'open'],
    ]) {
      const response = await ann.send('POST', `${url}/${action}`)
      expect(response.status).toBe(200)
      expect(((await response.json()) as Task).status).toBe(status)
    }

    expect((await ann.send('DELETE', url)).status).toBe(204)
    await expectError(await ann.send('GET', url), 404, 'NOT_FOUND')
  })

  it.each([
    ['no title', {}],
    ['a 201-character title', { title: 'a'.repeat(201) }],
    ['notes over 2000', { title: 'a', notes: 'n'.repeat(2001) }],
    ['a day that does not exist', { title: 'a', dueDate: '2026-02-30' }],
    ['a word as a date', { title: 'a', dueDate: 'tomorrow' }],
    ['an unknown priority', { title: 'a', priority: 'critical' }],
    ['a sixth label', { title: 'a', labels: ['1', '2', '3', '4', '5', '6'] }],
    ['a long label', { title: 'a', labels: ['l'.repeat(31)] }],
  ])('refuses %s on create and on change', async (_name, body) => {
    const task = await ann.createTask({ title: 'Same' })
    const before = snapshot(t.database)
    await expectError(await ann.send('POST', '/tasks', { body }), 400, 'VALIDATION_ERROR')
    await expectError(
      await ann.send('PATCH', `/tasks/${task.id}`, { body }),
      400,
      'VALIDATION_ERROR',
    )
    expect(snapshot(t.database)).toEqual(before)
  })

  it('answers 404 for an unknown project or task', async () => {
    const before = snapshot(t.database)
    await expectError(
      await ann.send('POST', '/tasks', { body: { title: 'a', projectId: 'nope' } }),
      404,
      'NOT_FOUND',
    )
    for (const [method, path] of [
      ['GET', '/tasks/nope'],
      ['PATCH', '/tasks/nope'],
      ['DELETE', '/tasks/nope'],
      ['POST', '/tasks/nope/complete'],
      ['POST', '/tasks/nope/reopen'],
    ] as const) {
      const body = method === 'PATCH' ? { title: 'b' } : undefined
      await expectError(await ann.send(method, path, { body }), 404, 'NOT_FOUND')
    }
    expect(snapshot(t.database)).toEqual(before)
  })
})

describe('labels', () => {
  it('lists with open counts and removes a label without removing tasks', async () => {
    await ann.createTask({ title: 'Ring', labels: ['phone'] })
    const [label] = (await (await ann.send('GET', '/labels')).json()) as Label[]
    expect(label).toMatchObject({ name: 'phone', openCount: 1 })

    await expectError(await ann.send('DELETE', '/labels/nope'), 404, 'NOT_FOUND')
    expect((await ann.send('DELETE', `/labels/${label!.id}`)).status).toBe(204)
    expect(await (await ann.send('GET', '/labels')).json()).toEqual([])
    expect(await ann.titles()).toEqual(['Ring'])
  })
})

describe('the label limit', () => {
  it('refuses a new label on create and on change, and writes nothing', async () => {
    for (let n = 0; n < 20; n += 1) {
      const names = [1, 2, 3, 4, 5].map((i) => `label ${n}-${i}`)
      await ann.createTask({ title: `Task ${n}`, labels: names })
    }
    const task = await ann.createTask({ title: 'Plain' })
    const before = snapshot(t.database)
    const body = { title: 'One more', labels: ['the 101st'] }

    await expectError(await ann.send('POST', '/tasks', { body }), 409, 'LIMIT_REACHED')
    const changed = await ann.send('PATCH', `/tasks/${task.id}`, { body })
    await expectError(changed, 409, 'LIMIT_REACHED')
    expect(snapshot(t.database)).toEqual(before)
  })
})

describe('list views and filters', () => {
  beforeEach(async () => {
    const work = await ann.createProject('Work')
    await ann.createTask({ title: 'Late', dueDate: '2026-12-15', priority: 'urgent' })
    await ann.createTask({ title: 'Now', dueDate: TODAY, projectId: work.id, labels: ['Desk'] })
    await ann.createTask({ title: 'Soon', dueDate: '2026-12-17', notes: 'bring Étude' })
    await ann.createTask({ title: 'Someday', projectId: work.id })
    const done = await ann.createTask({ title: 'Finished', dueDate: TODAY })
    await ann.send('POST', `/tasks/${done.id}/complete`)
  })

  it('serves each view', async () => {
    const work = (await ann.projects()).find((project) => project.name === 'Work')!
    expect(await ann.titles('&view=inbox')).toEqual(['Late', 'Soon'])
    expect(await ann.titles('&view=today')).toEqual(['Late', 'Now'])
    expect(await ann.titles('&view=upcoming')).toEqual(['Soon'])
    expect(await ann.titles(`&view=project&projectId=${work.id}`)).toEqual(['Now', 'Someday'])
    expect(await ann.titles('&view=label&label=desk')).toEqual(['Now'])
  })

  it('filters by status, priority and search text, together', async () => {
    expect(await ann.titles()).toEqual(['Late', 'Now', 'Soon', 'Someday'])
    expect(await ann.titles('&status=done')).toEqual(['Finished'])
    expect(await ann.titles('&status=all&view=today')).toContain('Finished')
    expect(await ann.titles('&priority=urgent')).toEqual(['Late'])
    expect(await ann.titles(`&q=${encodeURIComponent('étude')}`)).toEqual(['Soon'])
    expect(await ann.titles('&q=so&view=inbox')).toEqual(['Soon'])
  })

  it('counts the open tasks of the sidebar for the given day', async () => {
    const counts = async (today: string) =>
      (await ann.send('GET', `/tasks/counts?today=${today}`)).json()
    expect(await counts(TODAY)).toEqual({ inbox: 2, today: 2, upcoming: 1, doneToday: 0 })
    expect(await counts('2026-12-17')).toEqual({ inbox: 2, today: 3, upcoming: 0, doneToday: 0 })
  })

  it.each([
    '/tasks',
    '/tasks?today=16-12-2026',
    `/tasks?today=${TODAY}&view=week`,
    `/tasks?today=${TODAY}&view=project`,
    `/tasks?today=${TODAY}&view=label`,
    `/tasks?today=${TODAY}&status=maybe`,
    `/tasks?today=${TODAY}&q=${'a'.repeat(101)}`,
    '/tasks/counts',
    '/tasks/counts?today=2026-1-1',
  ])('refuses %s', async (path) => {
    await expectError(await ann.send('GET', path), 400, 'VALIDATION_ERROR')
  })

  it('answers 404 for an unknown project id', async () => {
    const response = await ann.send('GET', `/tasks?today=${TODAY}&projectId=nope`)
    await expectError(response, 404, 'NOT_FOUND')
  })
})
