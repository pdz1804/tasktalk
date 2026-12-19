import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MAX_IMPORT_BYTES } from '../../../src/server/routes/input.ts'
import type { Subtask } from '../../../src/shared/subtasks.ts'
import type { Task } from '../../../src/shared/tasks.ts'
import type { DataExportV1 } from '../../../src/shared/transfer.ts'
import { closeDatabase, snapshot } from '../../helpers/db.ts'
import { HOST, ORIGIN, TODAY, expectError, setup, signUp } from './helpers.ts'

type Person = Awaited<ReturnType<typeof signUp>>

let t: ReturnType<typeof setup>
let ann: Person
let bob: Person

beforeEach(async () => {
  t = setup()
  ann = await signUp(t.app, 'ann@example.com')
  bob = await signUp(t.app, 'bob@example.com')
})
afterEach(() => {
  expect(t.logged).toEqual([])
  closeDatabase(t.database)
})

describe('subtasks routes', () => {
  it('lists, creates, updates and deletes subtasks in order', async () => {
    const task = await ann.createTask({ title: 'Pack' })
    const firstRes = await ann.send('POST', `/tasks/${task.id}/subtasks`, {
      body: { title: '  Passport  ' },
    })
    expect(firstRes.status).toBe(201)
    const first = (await firstRes.json()) as Subtask
    expect(first).toMatchObject({ title: 'Passport', done: false, position: 1 })

    const second = (await (
      await ann.send('POST', `/tasks/${task.id}/subtasks`, { body: { title: 'Charger' } })
    ).json()) as Subtask
    expect(second).toMatchObject({ title: 'Charger', done: false, position: 2 })

    const patched = await ann.send('PATCH', `/tasks/${task.id}/subtasks/${first.id}`, {
      body: { done: true, title: 'Passport copy' },
    })
    expect(patched.status).toBe(200)
    expect(await patched.json()).toMatchObject({
      id: first.id,
      title: 'Passport copy',
      done: true,
      position: 1,
    })

    const listed = (await (await ann.send('GET', `/tasks/${task.id}/subtasks`)).json()) as Subtask[]
    expect(listed.map((item) => item.title)).toEqual(['Passport copy', 'Charger'])

    const fetched = (await (await ann.send('GET', `/tasks/${task.id}`)).json()) as Task
    expect(fetched).toMatchObject({ subtaskCount: 2, doneSubtaskCount: 1 })

    expect((await ann.send('DELETE', `/tasks/${task.id}/subtasks/${first.id}`)).status).toBe(204)
    const remaining = (await (
      await ann.send('GET', `/tasks/${task.id}/subtasks`)
    ).json()) as Subtask[]
    expect(remaining.map((item) => item.id)).toEqual([second.id])
  })

  it('refuses invalid payloads and isolates subtasks across accounts', async () => {
    const task = await ann.createTask({ title: 'Private' })
    const item = (await (
      await ann.send('POST', `/tasks/${task.id}/subtasks`, { body: { title: 'Step' } })
    ).json()) as Subtask
    const before = snapshot(t.database)

    await expectError(
      await ann.send('POST', `/tasks/${task.id}/subtasks`, { body: { title: '   ' } }),
      400,
      'VALIDATION_ERROR',
    )
    await expectError(
      await ann.send('PATCH', `/tasks/${task.id}/subtasks/${item.id}`, { body: {} }),
      400,
      'VALIDATION_ERROR',
    )
    await expectError(await bob.send('GET', `/tasks/${task.id}/subtasks`), 404, 'NOT_FOUND')
    await expectError(
      await bob.send('POST', `/tasks/${task.id}/subtasks`, { body: { title: 'Nope' } }),
      404,
      'NOT_FOUND',
    )
    await expectError(
      await bob.send('PATCH', `/tasks/${task.id}/subtasks/${item.id}`, { body: { done: true } }),
      404,
      'NOT_FOUND',
    )
    await expectError(
      await bob.send('DELETE', `/tasks/${task.id}/subtasks/${item.id}`),
      404,
      'NOT_FOUND',
    )
    expect(snapshot(t.database)).toEqual(before)
  })
})

describe('recurrence and bulk routes', () => {
  it('supports recurring task creation and completion through REST', async () => {
    const task = await ann.createTask({
      title: 'Standup',
      dueDate: TODAY,
      recurrence: { kind: 'daily' },
    })
    expect(task.recurrence).toEqual({ kind: 'daily' })

    const completed = (await (await ann.send('POST', `/tasks/${task.id}/complete`)).json()) as Task
    expect(completed.id).toBe(task.id)
    expect(completed.status).toBe('done')

    const open = (await (
      await ann.send('GET', `/tasks?today=${TODAY}&status=open`)
    ).json()) as Task[]
    expect(open).toHaveLength(1)
    expect(open[0]).toMatchObject({
      title: 'Standup',
      dueDate: '2026-12-17',
      recurrence: { kind: 'daily' },
    })
  })

  it('applies bulk actions atomically and rejects foreign ids or bad shapes', async () => {
    const a = await ann.createTask({ title: 'A' })
    const b = await ann.createTask({ title: 'B' })
    const foreign = await bob.createTask({ title: 'Bob' })
    const work = await ann.createProject('Work')

    expect(
      (
        await ann.send('POST', '/tasks/bulk', {
          body: { taskIds: [a.id, b.id], action: 'move', projectId: work.id },
        })
      ).status,
    ).toBe(204)
    expect(
      (
        await ann.send('POST', '/tasks/bulk', {
          body: { taskIds: [a.id, b.id], action: 'setPriority', priority: 'high' },
        })
      ).status,
    ).toBe(204)
    expect(
      (
        await ann.send('POST', '/tasks/bulk', {
          body: { taskIds: [a.id], action: 'setDueDate', dueDate: TODAY },
        })
      ).status,
    ).toBe(204)
    expect(
      (
        await ann.send('POST', '/tasks/bulk', {
          body: { taskIds: [a.id], action: 'complete' },
        })
      ).status,
    ).toBe(204)
    expect(
      (
        await ann.send('POST', '/tasks/bulk', {
          body: { taskIds: [a.id], action: 'reopen' },
        })
      ).status,
    ).toBe(204)

    const before = snapshot(t.database)
    await expectError(
      await ann.send('POST', '/tasks/bulk', {
        body: { taskIds: [a.id, foreign.id], action: 'delete' },
      }),
      404,
      'NOT_FOUND',
    )
    await expectError(
      await ann.send('POST', '/tasks/bulk', {
        body: { taskIds: [a.id], action: 'complete', priority: 'high' },
      }),
      400,
      'VALIDATION_ERROR',
    )
    expect(snapshot(t.database)).toEqual(before)

    expect(
      (
        await ann.send('POST', '/tasks/bulk', {
          body: { taskIds: [a.id, b.id], action: 'delete' },
        })
      ).status,
    ).toBe(204)
    expect(await ann.titles('&status=all')).toEqual([])
  })
})

describe('export and import routes', () => {
  it('exports JSON and CSV with no-store headers and round-trips into another account', async () => {
    const project = await ann.createProject('Trips')
    const task = await ann.createTask({
      title: 'Book flights',
      projectId: project.id,
      labels: ['travel'],
      dueDate: TODAY,
    })
    await ann.send('POST', `/tasks/${task.id}/subtasks`, { body: { title: 'Compare prices' } })

    const jsonRes = await ann.send('GET', '/export')
    expect(jsonRes.status).toBe(200)
    expect(jsonRes.headers.get('cache-control')).toBe('no-store')
    expect(jsonRes.headers.get('content-type')).toContain('application/json')
    expect(jsonRes.headers.get('content-disposition')).toBe(
      'attachment; filename="tasktalk-export.json"',
    )
    const exported = (await jsonRes.json()) as DataExportV1
    expect(exported.formatVersion).toBe(1)

    const csvRes = await ann.send('GET', '/export?format=csv')
    expect(csvRes.status).toBe(200)
    expect(csvRes.headers.get('cache-control')).toBe('no-store')
    expect(csvRes.headers.get('content-type')).toContain('text/csv')
    expect(csvRes.headers.get('content-disposition')).toBe(
      'attachment; filename="tasktalk-tasks.csv"',
    )
    expect(await csvRes.text()).toContain('Book flights')

    await expectError(await ann.send('GET', '/export?format=xml'), 400, 'VALIDATION_ERROR')

    const imported = await bob.send('POST', '/import', { body: exported })
    expect(imported.status).toBe(204)
    expect(await bob.titles('&status=all')).toEqual(['Book flights'])
    expect((await bob.projects()).map((p) => p.name)).toContain('Trips')
  })

  it('returns row-level validation errors and rejects invalid or empty JSON bodies', async () => {
    const before = snapshot(t.database)
    await expectError(await ann.send('POST', '/import', { raw: '' }), 400, 'VALIDATION_ERROR')
    await expectError(await ann.send('POST', '/import', { raw: '{bad' }), 400, 'VALIDATION_ERROR')

    const invalid = {
      formatVersion: 1,
      projects: [{ ref: 1, name: 'Inbox', isInbox: true, createdAt: '2026-12-16T00:00:00.000Z' }],
      labels: [],
      tasks: [
        {
          projectRef: 1,
          labelRefs: [],
          title: 'Broken',
          notes: '',
          dueDate: null,
          priority: 'medium',
          status: 'done',
          completedAt: null,
          createdAt: '2026-12-16T00:00:00.000Z',
          updatedAt: '2026-12-16T00:00:00.000Z',
          recurrence: null,
          recurrenceAdvanced: false,
          subtasks: [],
        },
      ],
    }
    const err = await expectError(
      await ann.send('POST', '/import', { body: invalid }),
      400,
      'VALIDATION_ERROR',
    )
    expect(err.fields).toBeDefined()
    expect(Object.keys(err.fields!).some((key) => key.startsWith('tasks.1'))).toBe(true)
    expect(snapshot(t.database)).toEqual(before)
  })

  it('caps streamed import bodies at 1 MiB even without Content-Length', async () => {
    const before = snapshot(t.database)
    const encoder = new TextEncoder()
    const chunkSize = 64 * 1024
    const totalChunks = Math.ceil((MAX_IMPORT_BYTES + 1024) / chunkSize)
    let sent = 0
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent === 0) {
          controller.enqueue(encoder.encode('{"pad":"'))
        } else if (sent <= totalChunks) {
          controller.enqueue(encoder.encode('a'.repeat(chunkSize)))
        } else {
          controller.enqueue(encoder.encode('"}'))
          controller.close()
        }
        sent += 1
      },
    })
    const response = await t.app.request(`${ORIGIN}/api/import`, {
      method: 'POST',
      headers: {
        Host: HOST,
        Origin: ORIGIN,
        Cookie: ann.cookie,
        'Content-Type': 'application/json',
      },
      body: stream,
      duplex: 'half',
    } as RequestInit)
    await expectError(response, 413, 'PAYLOAD_TOO_LARGE')
    expect(snapshot(t.database)).toEqual(before)
  })
})

describe('counts timeZone query parameter', () => {
  it('accepts an omitted timeZone, a valid IANA timeZone, and rejects an invalid one', async () => {
    const task = await ann.createTask({ title: 'Evening', dueDate: TODAY })
    await ann.send('POST', `/tasks/${task.id}/complete`)

    const utc = await ann.send('GET', `/tasks/counts?today=${TODAY}`)
    expect(utc.status).toBe(200)
    expect(await utc.json()).toMatchObject({ inbox: 0, today: 0, upcoming: 0 })

    const zoned = await ann.send(
      'GET',
      `/tasks/counts?today=${TODAY}&timeZone=${encodeURIComponent('America/New_York')}`,
    )
    expect(zoned.status).toBe(200)
    expect(await zoned.json()).toMatchObject({ inbox: 0, today: 0, upcoming: 0 })

    await expectError(
      await ann.send('GET', `/tasks/counts?today=${TODAY}&timeZone=Mars/Olympus`),
      400,
      'VALIDATION_ERROR',
    )
  })
})
