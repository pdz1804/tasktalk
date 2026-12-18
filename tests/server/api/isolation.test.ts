import type { UIMessage } from 'ai'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mockScripts, scriptMessage } from '../../../src/server/ai/index.ts'
import type { Label } from '../../../src/shared/labels.ts'
import { closeDatabase, snapshot } from '../../helpers/db.ts'
import { chunksOfType, readChunks, userMessage } from '../ai/helpers.ts'
import { TODAY, expectError, setup, signUp } from './helpers.ts'

type Person = Awaited<ReturnType<typeof signUp>>

let t: ReturnType<typeof setup>
let ann: Person
let bob: Person
let ids: { project: string; task: string; label: string }

beforeEach(async () => {
  t = setup({ AI_PROVIDER: 'mock' })
  ann = await signUp(t.app, 'ann@example.com')
  bob = await signUp(t.app, 'bob@example.com')
  const project = await ann.createProject('Private plans')
  const task = await ann.createTask({
    title: 'Ann secret',
    dueDate: TODAY,
    projectId: project.id,
    labels: ['hidden'],
  })
  const [label] = (await (await ann.send('GET', '/labels')).json()) as Label[]
  ids = { project: project.id, task: task.id, label: label!.id }
})
afterEach(() => {
  expect(t.logged).toEqual([])
  closeDatabase(t.database)
})

describe('two accounts over REST', () => {
  it('answers 404 for every id of the other account and changes nothing', async () => {
    const own = await bob.createTask({ title: 'Bob task' })
    const before = snapshot(t.database)
    const attempts: [string, string, unknown?][] = [
      ['PATCH', `/projects/${ids.project}`, { name: 'Mine now' }],
      ['DELETE', `/projects/${ids.project}`],
      ['DELETE', `/labels/${ids.label}`],
      ['GET', `/tasks/${ids.task}`],
      ['PATCH', `/tasks/${ids.task}`, { title: 'Changed' }],
      ['POST', `/tasks/${ids.task}/complete`],
      ['POST', `/tasks/${ids.task}/reopen`],
      ['DELETE', `/tasks/${ids.task}`],
      ['GET', `/tasks?today=${TODAY}&projectId=${ids.project}`],
      ['GET', `/tasks?today=${TODAY}&view=project&projectId=${ids.project}`],
      ['POST', '/tasks', { title: 'Sneaky', projectId: ids.project }],
      ['PATCH', `/tasks/${own.id}`, { projectId: ids.project }],
    ]
    for (const [method, path, body] of attempts) {
      await expectError(await bob.send(method, path, { body }), 404, 'NOT_FOUND')
    }
    expect(snapshot(t.database)).toEqual(before)
  })

  it('shows no row of the other account in any list, count or search', async () => {
    for (const query of ['', '&view=inbox', '&view=today', '&view=upcoming', '&status=all']) {
      expect(await bob.titles(query)).toEqual([])
    }
    expect(await bob.titles('&q=secret')).toEqual([])
    expect(await bob.titles('&view=label&label=hidden')).toEqual([])
    expect(await (await bob.send('GET', '/labels')).json()).toEqual([])
    expect((await bob.projects()).map((p) => [p.name, p.openCount])).toEqual([['Inbox', 0]])
    expect(await (await bob.send('GET', `/tasks/counts?today=${TODAY}`)).json()).toEqual({
      inbox: 0,
      today: 0,
      upcoming: 0,
      doneToday: 0,
    })
  })
})

describe('two accounts over chat with the scripted model', () => {
  const chat = async (person: Person, text: string) => {
    const messages: UIMessage[] = [userMessage(text)]
    const response = await person.send('POST', '/chat', { body: { messages, today: TODAY } })
    expect(response.status).toBe(200)
    return readChunks(response)
  }
  const outputs = (chunks: Awaited<ReturnType<typeof chat>>) =>
    chunksOfType(chunks, 'tool-output-available').map((chunk) => chunk.output)

  it('cannot change the other account task by its id', async () => {
    const before = snapshot(t.database)
    const chunks = await chat(bob, scriptMessage(mockScripts.foreignUpdate, ids.task))
    expect(outputs(chunks)).toEqual([expect.objectContaining({ ok: false, code: 'NOT_FOUND' })])
    expect(snapshot(t.database)).toEqual(before)
  })

  it('does not list the other account tasks, while the owner does see them', async () => {
    const script = scriptMessage(mockScripts.foreignList)
    expect(outputs(await chat(bob, script))).toEqual([{ ok: true, tasks: [] }])
    expect(JSON.stringify(outputs(await chat(ann, script)))).toContain('Ann secret')
  })

  it('says the model is configured only to a signed-in person', async () => {
    expect(await (await ann.send('GET', '/chat/status')).json()).toEqual({ configured: true })
  })
})
