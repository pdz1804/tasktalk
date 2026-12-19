import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  closeDatabase,
  createTestDatabase,
  createTestUser,
  snapshot,
  type TestUser,
} from '../../helpers/db.ts'
import * as services from '../../../src/server/services/index.ts'
import { TOOL_CALL_ERROR_TEXT } from '../../../src/server/ai/chat-route.ts'
import type { Database } from '../../../src/server/types.ts'
import {
  TODAY,
  chatApp,
  chunksOfType,
  modelOf,
  post,
  providing,
  readChunks,
  textStep,
  toolCallStep,
  userMessage,
} from './helpers.ts'

let database: Database
let a: TestUser
let b: TestUser

beforeEach(() => {
  database = createTestDatabase()
  a = createTestUser(database)
  b = createTestUser(database)
})
afterEach(() => closeDatabase(database))

/** Runs one tool call through the route and returns what the tool answered. */
async function callTool(
  name: string,
  input: unknown,
  { user = a.id }: { user?: string } = {},
): Promise<unknown> {
  const model = modelOf(toolCallStep({ name, input }), textStep('done'))
  const response = await post(chatApp(database, providing(model)), [userMessage('go')], { user })
  const chunks = await readChunks(response)
  const outputs = chunksOfType(chunks, 'tool-output-available')
  return outputs[0]?.output
}

const today = (userId: string, status: 'open' | 'done' | 'all' = 'all') =>
  services.listTasks(database, userId, { today: TODAY, status })

describe('listProjects', () => {
  it('lists the person own projects with open counts and nobody else', async () => {
    const work = services.createProject(database, a.id, { name: 'Work' })
    services.createProject(database, b.id, { name: 'Secret plans' })
    services.createTask(database, a.id, { title: 'One', projectId: work.id })
    expect(await callTool('listProjects', {})).toEqual({
      ok: true,
      projects: [
        { id: a.inboxId, name: 'Inbox', openCount: 0 },
        { id: work.id, name: 'Work', openCount: 1 },
      ],
    })
  })
})

describe('listTasks', () => {
  it('lists open tasks by default, in the chat shape', async () => {
    const work = services.createProject(database, a.id, { name: 'Work' })
    services.createTask(database, a.id, {
      title: 'Pay rent',
      dueDate: '2026-12-18',
      priority: 'high',
      projectId: work.id,
      labels: ['home'],
    })
    const done = services.createTask(database, a.id, { title: 'Old' })
    services.completeTask(database, a.id, done.id)
    const output = (await callTool('listTasks', {})) as { tasks: unknown[] }
    expect(output.tasks).toEqual([
      expect.objectContaining({
        title: 'Pay rent',
        dueDate: '2026-12-18',
        priority: 'high',
        status: 'open',
        project: 'Work',
        labels: ['home'],
      }),
    ])
  })

  it('filters by status, text, label, priority, due range and limit', async () => {
    services.createTask(database, a.id, { title: 'Alpha', labels: ['x'], dueDate: '2026-12-20' })
    services.createTask(database, a.id, {
      title: 'Beta',
      priority: 'urgent',
      dueDate: '2026-12-30',
    })
    const gamma = services.createTask(database, a.id, { title: 'Gamma alpha' })
    services.completeTask(database, a.id, gamma.id)
    const titles = async (input: unknown) =>
      ((await callTool('listTasks', input)) as { tasks: { title: string }[] }).tasks.map(
        (task) => task.title,
      )
    expect(await titles({ status: 'done' })).toEqual(['Gamma alpha'])
    expect(await titles({ status: 'all', search: 'ALPHA' })).toEqual(['Alpha', 'Gamma alpha'])
    expect(await titles({ label: 'X' })).toEqual(['Alpha'])
    expect(await titles({ priority: 'urgent' })).toEqual(['Beta'])
    expect(await titles({ dueFrom: '2026-12-25', dueTo: '2026-12-31' })).toEqual(['Beta'])
    expect(await titles({ status: 'all', limit: 1 })).toHaveLength(1)
  })

  it('never shows the tasks of another person', async () => {
    services.createTask(database, b.id, { title: 'Private to b' })
    expect(await callTool('listTasks', { status: 'all' })).toEqual({ ok: true, tasks: [] })
  })

  it('answers NOT_FOUND for the project of another person, like an unknown one', async () => {
    const theirs = services.createProject(database, b.id, { name: 'Theirs' })
    const foreign = await callTool('listTasks', { projectId: theirs.id })
    const unknown = await callTool('listTasks', { projectId: 'no-such-project' })
    expect(foreign).toMatchObject({ ok: false, code: 'NOT_FOUND' })
    expect(foreign).toEqual(unknown)
  })
})

describe('createTask', () => {
  it('creates a task and returns a receipt', async () => {
    const work = services.createProject(database, a.id, { name: 'Work' })
    const output = (await callTool('createTask', {
      title: 'Pay rent',
      dueDate: '2026-12-18',
      priority: 'high',
      projectId: work.id,
      labels: ['home'],
      notes: 'Before noon',
    })) as { ok: boolean; task: { id: string }; receipt: unknown }
    const [created] = today(a.id)
    expect(created).toMatchObject({ title: 'Pay rent', notes: 'Before noon', projectName: 'Work' })
    expect(output.receipt).toEqual({
      action: 'created',
      taskId: created?.id,
      summary: "Created 'Pay rent' - Fri 18 Dec - High",
    })
    expect(output.task.id).toBe(created?.id)
  })

  it('puts the task in the Inbox by default and leaves the summary short', async () => {
    const output = (await callTool('createTask', { title: 'Call mom' })) as {
      receipt: { summary: string }
      task: { project: string }
    }
    expect(output.task.project).toBe('Inbox')
    expect(output.receipt.summary).toBe("Created 'Call mom'")
  })

  it('drops an account the model adds: the task is the signed-in person', async () => {
    await callTool('createTask', { title: 'Mine', userId: b.id, user_id: b.id })
    expect(today(a.id).map((task) => task.title)).toEqual(['Mine'])
    expect(today(b.id)).toEqual([])
  })

  it('answers NOT_FOUND for a project of another person and creates nothing', async () => {
    const theirs = services.createProject(database, b.id, { name: 'Theirs' })
    const before = snapshot(database)
    expect(await callTool('createTask', { title: 'Sneaky', projectId: theirs.id })).toMatchObject({
      ok: false,
      code: 'NOT_FOUND',
    })
    expect(snapshot(database)).toEqual(before)
  })

  it('answers LIMIT_REACHED as a value when a service says so, and creates nothing', async () => {
    for (let task = 0; task < 20; task += 1) {
      const names = [0, 1, 2, 3, 4].map((n) => `label-${task}-${n}`)
      services.createTask(database, a.id, { title: `Task ${task}`, labels: names })
    }
    const before = snapshot(database)
    expect(
      await callTool('createTask', { title: 'One too many', labels: ['new-label'] }),
    ).toMatchObject({
      ok: false,
      code: 'LIMIT_REACHED',
    })
    expect(snapshot(database)).toEqual(before)
  })

  it('refuses a value outside an enum, for create and for update, and changes nothing', async () => {
    const task = services.createTask(database, a.id, { title: 'Keep' })
    const before = snapshot(database)
    const logged: string[] = []
    for (const [name, input] of [
      ['createTask', { title: 'New', priority: 'extreme' }],
      ['updateTask', { id: task.id, priority: 'extreme' }],
      ['listTasks', { status: 'finished' }],
    ] as const) {
      const model = modelOf(toolCallStep({ name, input }), textStep('done'))
      const response = await post(
        chatApp(database, providing(model), { log: (message) => logged.push(message) }),
        [userMessage('go')],
        { user: a.id },
      )
      const chunks = await readChunks(response)
      expect(chunksOfType(chunks, 'tool-input-error')).toHaveLength(1)
      expect(chunksOfType(chunks, 'tool-output-available')).toHaveLength(0)
      expect(chunksOfType(chunks, 'error')).toEqual([])
      expect(chunksOfType(chunks, 'tool-input-error')[0]?.errorText).toBe(TOOL_CALL_ERROR_TEXT)
    }
    expect(snapshot(database)).toEqual(before)
    expect(logged).toEqual([])
  })

  it('refuses invalid arguments before any service runs, and the model may try again', async () => {
    const model = modelOf(
      toolCallStep({ name: 'createTask', input: { title: 'x'.repeat(201) } }),
      toolCallStep({ name: 'createTask', input: { title: 'Short' } }),
      textStep('done'),
    )
    const response = await post(chatApp(database, providing(model)), [userMessage('go')], {
      user: a.id,
    })
    const chunks = await readChunks(response)
    expect(chunksOfType(chunks, 'tool-input-error')).toHaveLength(1)
    expect(chunksOfType(chunks, 'tool-output-available')).toHaveLength(1)
    expect(today(a.id).map((task) => task.title)).toEqual(['Short'])
    expect(model.doStreamCalls).toHaveLength(3)
  })
})

describe('updateTask', () => {
  it('changes only the given fields and returns a receipt', async () => {
    const task = services.createTask(database, a.id, { title: 'Draft', notes: 'keep' })
    const output = (await callTool('updateTask', {
      id: task.id,
      title: 'Final',
      dueDate: '2026-12-17',
      priority: 'urgent',
    })) as { receipt: { action: string; summary: string } }
    expect(output.receipt).toEqual({
      action: 'updated',
      taskId: task.id,
      summary: "Updated 'Final' - Thu 17 Dec - Urgent",
    })
    expect(services.getTask(database, a.id, task.id)).toMatchObject({
      title: 'Final',
      notes: 'keep',
      dueDate: '2026-12-17',
    })
  })

  it('clears the notes and the due date with null', async () => {
    const task = services.createTask(database, a.id, {
      title: 'Draft',
      notes: 'old',
      dueDate: '2026-12-17',
    })
    await callTool('updateTask', { id: task.id, notes: null, dueDate: null })
    expect(services.getTask(database, a.id, task.id)).toMatchObject({ notes: null, dueDate: null })
  })

  it('refuses an update that changes nothing', async () => {
    const task = services.createTask(database, a.id, { title: 'Draft' })
    const before = snapshot(database)
    expect(await callTool('updateTask', { id: task.id })).toBeUndefined()
    expect(snapshot(database)).toEqual(before)
  })

  it('treats the task of another person exactly like a missing one and changes nothing', async () => {
    const theirs = services.createTask(database, b.id, { title: 'Theirs' })
    const before = snapshot(database)
    const foreign = await callTool('updateTask', { id: theirs.id, title: 'Hijacked' })
    const missing = await callTool('updateTask', { id: 'no-such-task', title: 'Hijacked' })
    expect(foreign).toMatchObject({ ok: false, code: 'NOT_FOUND' })
    expect(foreign).toEqual(missing)
    expect(snapshot(database)).toEqual(before)
  })
})

describe('completeTask', () => {
  it('completes by default and reopens with done false', async () => {
    const task = services.createTask(database, a.id, { title: 'Chore' })
    const done = (await callTool('completeTask', { id: task.id })) as {
      receipt: { action: string; summary: string }
    }
    expect(done.receipt).toEqual({
      action: 'completed',
      taskId: task.id,
      summary: "Completed 'Chore'",
    })
    expect(services.getTask(database, a.id, task.id).status).toBe('done')

    const reopened = (await callTool('completeTask', { id: task.id, done: false })) as {
      receipt: { action: string }
    }
    expect(reopened.receipt.action).toBe('reopened')
    expect(services.getTask(database, a.id, task.id).status).toBe('open')
  })

  it('answers NOT_FOUND for the task of another person', async () => {
    const theirs = services.createTask(database, b.id, { title: 'Theirs' })
    expect(await callTool('completeTask', { id: theirs.id })).toMatchObject({
      ok: false,
      code: 'NOT_FOUND',
    })
    expect(services.getTask(database, b.id, theirs.id).status).toBe('open')
  })

  it('returns LIMIT_REACHED and rolls completion back at the account task cap', async () => {
    const task = services.createTask(database, a.id, {
      title: 'Repeating at capacity',
      dueDate: TODAY,
      recurrence: { kind: 'daily' },
    })
    const insert = database.$client.prepare(
      "insert into tasks (id, user_id, project_id, title, priority, status, created_at, updated_at) values (?, ?, ?, 'Filler', 'medium', 'open', '2026-12-16T00:00:00.000Z', '2026-12-16T00:00:00.000Z')",
    )
    const fill = database.$client.transaction(() => {
      for (let index = 1; index < 10_000; index += 1)
        insert.run(`chat-cap-${a.id}-${index}`, a.id, a.inboxId)
    })
    fill()
    expect(await callTool('completeTask', { id: task.id })).toMatchObject({
      ok: false,
      code: 'LIMIT_REACHED',
    })
    expect(services.getTask(database, a.id, task.id).status).toBe('open')
  })
})

describe('several steps in one message', () => {
  it('lets the model use the result of one call in the next', async () => {
    const model = modelOf(
      toolCallStep({ name: 'createTask', input: { title: 'One' } }),
      toolCallStep({ name: 'listTasks', input: {} }),
      textStep('Created and listed.'),
    )
    const response = await post(chatApp(database, providing(model)), [userMessage('go')], {
      user: a.id,
    })
    const chunks = await readChunks(response)
    const outputs = chunksOfType(chunks, 'tool-output-available').map((chunk) => chunk.output)
    expect(outputs).toHaveLength(2)
    expect(outputs[1]).toMatchObject({ ok: true, tasks: [{ title: 'One' }] })
    // The second model call saw the first result.
    expect(JSON.stringify(model.doStreamCalls[1]?.prompt)).toContain('"Created \'One\'"')
  })
})
