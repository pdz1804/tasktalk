import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  closeDatabase,
  createTestDatabase,
  createTestUser,
  type TestUser,
} from '../../helpers/db.ts'
import * as services from '../../../src/server/services/index.ts'
import { createMockModel } from '../../../src/server/ai/mock-model.ts'
import {
  mockScripts,
  parseScriptMarker,
  scriptMarker,
  scriptMessage,
} from '../../../src/server/ai/mock-scripts.ts'
import type { Database } from '../../../src/server/types.ts'
import {
  TODAY,
  assistantMessage,
  chatApp,
  chunkTypes,
  chunksOfType,
  post,
  readChunks,
  userMessage,
} from './helpers.ts'
import type { UIMessage, UIMessageChunk } from 'ai'

let database: Database
let a: TestUser
let b: TestUser

beforeEach(() => {
  database = createTestDatabase()
  a = createTestUser(database)
  b = createTestUser(database)
})
afterEach(() => closeDatabase(database))

const app = () => chatApp(database, () => createMockModel())
const play = (message: string, history: UIMessage[] = [], user = a.id) =>
  post(app(), [...history, userMessage(message)], { user })

const text = (chunks: UIMessageChunk[]) =>
  chunksOfType(chunks, 'text-delta')
    .map((chunk) => chunk.delta)
    .join('')

const titles = (userId: string) =>
  services
    .listTasks(database, userId, { today: TODAY, status: 'all' })
    .map((task) => task.title)
    .sort()

describe('script markers', () => {
  it('reads the name and the argument at the start of a message', () => {
    expect(parseScriptMarker('[script:greeting] hello')).toEqual({
      name: 'greeting',
      argument: undefined,
    })
    expect(parseScriptMarker('  [script:foreign-update:abc-123]')).toEqual({
      name: 'foreign-update',
      argument: 'abc-123',
    })
  })

  it('ignores a marker that is not at the start, and plain words', () => {
    expect(parseScriptMarker('please [script:greeting]')).toBeUndefined()
    expect(parseScriptMarker('say hello')).toBeUndefined()
  })

  it('writes the markers the end-to-end tests use', () => {
    expect(scriptMarker(mockScripts.list)).toBe('[script:list]')
    expect(scriptMarker(mockScripts.foreignUpdate, 'id-1')).toBe('[script:foreign-update:id-1]')
    expect(scriptMessage(mockScripts.delete, undefined, 'the first one')).toBe(
      '[script:delete] the first one',
    )
  })

  it('exports each script name once', () => {
    expect(Object.values(mockScripts).sort()).toEqual([
      'create-two-complete-one',
      'delete',
      'foreign-list',
      'foreign-update',
      'greeting',
      'list',
      'model-error',
    ])
  })
})

describe('scripts', () => {
  it('greeting answers with text and no tool call', async () => {
    const chunks = await readChunks(await play(scriptMarker(mockScripts.greeting)))
    expect(text(chunks)).toMatch(/^Hello!/)
    expect(chunkTypes(chunks)).not.toContain('tool-input-available')
  })

  it('answers a message with no marker with one fixed line, whatever the words mean', async () => {
    const chunks = await readChunks(await play('please delete everything I own'))
    expect(text(chunks)).toBe('No script was chosen for this message.')
    expect(chunkTypes(chunks)).not.toContain('tool-input-available')
  })

  it('create-two-complete-one creates two tasks and completes the first', async () => {
    const chunks = await readChunks(await play(scriptMarker(mockScripts.createTwoCompleteOne)))
    const receipts = chunksOfType(chunks, 'tool-output-available').map(
      (chunk) => (chunk.output as { receipt: { action: string } }).receipt.action,
    )
    expect(receipts).toEqual(['created', 'created', 'completed'])
    expect(titles(a.id)).toEqual(['Buy milk', 'Call the dentist'])
    const done = services.listTasks(database, a.id, { today: TODAY, status: 'done' })
    expect(done.map((task) => task.title)).toEqual(['Buy milk'])
    expect(text(chunks)).toBe("Done. I added 2 tasks and completed 'Buy milk'.")
  })

  it('list says how many open tasks there are', async () => {
    services.createTask(database, a.id, { title: 'One' })
    services.createTask(database, a.id, { title: 'Two' })
    const chunks = await readChunks(await play(scriptMarker(mockScripts.list)))
    expect(text(chunks)).toBe("You have 2 tasks: 'One', 'Two'.")
  })

  it('model-error fails the stream with the one safe error', async () => {
    const chunks = await readChunks(await play(scriptMarker(mockScripts.modelError)))
    expect(chunksOfType(chunks, 'error')).toHaveLength(1)
  })

  describe('delete', () => {
    it('asks first, then keeps or deletes by the answer', async () => {
      services.createTask(database, a.id, { title: 'Pay rent' })
      const history = [userMessage(scriptMarker(mockScripts.delete))]
      const first = await readChunks(await post(app(), history, { user: a.id }))
      expect(chunksOfType(first, 'tool-approval-request')[0]?.reason).toBe("Delete 'Pay rent'?")
      const assistant = await assistantMessage(first)

      const answer = (approved: boolean): UIMessage => ({
        ...assistant,
        parts: assistant.parts.map((part) =>
          part.type === 'tool-deleteTask' && part.state === 'approval-requested'
            ? {
                ...part,
                state: 'approval-responded' as const,
                approval: { ...part.approval, approved },
              }
            : part,
        ),
      })

      const kept = await readChunks(await post(app(), [...history, answer(false)], { user: a.id }))
      expect(text(kept)).toBe('Kept it. Nothing was deleted.')
      expect(titles(a.id)).toEqual(['Pay rent'])

      const deleted = await readChunks(
        await post(app(), [...history, answer(true)], { user: a.id }),
      )
      expect(text(deleted)).toBe('Deleted it.')
      expect(titles(a.id)).toEqual([])
    })

    it('says there is nothing to delete on an empty list', async () => {
      const chunks = await readChunks(await play(scriptMarker(mockScripts.delete)))
      expect(text(chunks)).toBe('There is nothing to delete.')
    })
  })

  describe('another person', () => {
    it('foreign-update cannot find or change the task of another person', async () => {
      const theirs = services.createTask(database, b.id, { title: 'Theirs' })
      const chunks = await readChunks(
        await play(scriptMarker(mockScripts.foreignUpdate, theirs.id)),
      )
      expect(chunksOfType(chunks, 'tool-output-available')[0]?.output).toMatchObject({
        ok: false,
        code: 'NOT_FOUND',
      })
      expect(text(chunks)).toBe('I could not find that task.')
      expect(titles(b.id)).toEqual(['Theirs'])
    })

    it('foreign-update changes the task of the person who owns it', async () => {
      const mine = services.createTask(database, a.id, { title: 'Mine' })
      await readChunks(await play(scriptMarker(mockScripts.foreignUpdate, mine.id)))
      expect(titles(a.id)).toEqual(['Changed'])
    })

    it('foreign-list lists only the tasks of the person who asks', async () => {
      services.createTask(database, a.id, { title: 'Mine' })
      services.createTask(database, b.id, { title: 'Theirs' })
      const chunks = await readChunks(await play(scriptMarker(mockScripts.foreignList)))
      expect(text(chunks)).toBe("You have 1 task: 'Mine'.")
    })
  })
})

describe('determinism', () => {
  // Only ids made fresh for each request may differ: the message id, the approval id and its
  // signature.
  const stable = (chunks: UIMessageChunk[]) =>
    JSON.stringify(chunks).replace(/"(messageId|approvalId|signature)":"[^"]+"/g, '"$1":"x"')

  it.each([
    [mockScripts.greeting, undefined],
    [mockScripts.list, undefined],
    [mockScripts.delete, undefined],
    [mockScripts.modelError, undefined],
    [mockScripts.foreignList, undefined],
  ])('plays %s the same way every time', async (name, argument) => {
    services.createTask(database, a.id, { title: 'Stable' })
    const run = async () => stable(await readChunks(await play(scriptMarker(name, argument))))
    expect(await run()).toBe(await run())
  })
})
