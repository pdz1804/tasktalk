import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { chatApp } from '../server/ai/helpers.ts'
import { loadConfig } from '../../src/server/config.ts'
import { createModelFactory } from '../../src/server/ai/index.ts'
import {
  assistantMessage,
  chunkTypes,
  chunksOfType,
  post,
  readChunks,
  userMessage,
} from '../server/ai/helpers.ts'
import * as services from '../../src/server/services/index.ts'
import { closeDatabase, createTestDatabase, createTestUser } from '../helpers/db.ts'
import type { Database } from '../../src/server/types.ts'
import type { TestUser } from '../helpers/db.ts'

// The one place a real model is called. It runs only on a computer that has `AI_API_KEY` set
// (and optionally `AI_MODEL` and `AI_BASE_URL`); CI never sets it, so there it reports as skipped.

const apiKey = process.env.AI_API_KEY?.trim()
const TODAY = '2026-12-16'
const TIMEOUT = 90_000

describe.skipIf(!apiKey)('chat with a real model', () => {
  let database: Database
  let person: TestUser

  beforeEach(() => {
    database = createTestDatabase()
    person = createTestUser(database)
  })
  afterEach(() => closeDatabase(database))

  function app() {
    const config = loadConfig(
      {
        NODE_ENV: 'test',
        SESSION_SECRET: 'live-test-secret-live-test-secret-1234',
        AI_API_KEY: apiKey,
        AI_MODEL: process.env.AI_MODEL,
        AI_BASE_URL: process.env.AI_BASE_URL,
      },
      { warn: () => {} },
    )
    return chatApp(database, createModelFactory(config), { config })
  }

  it(
    'fills the createTask schema from a plain sentence',
    async () => {
      const response = await post(
        app(),
        [userMessage('Add a task to pay the rent on Friday, high priority.')],
        { user: person.id, today: TODAY },
      )
      const chunks = await readChunks(response)
      expect(chunksOfType(chunks, 'error')).toEqual([])

      const [task] = services.listTasks(database, person.id, { today: TODAY })
      expect(task?.title.toLowerCase()).toContain('rent')
      expect(task?.dueDate).toBe('2026-12-18')
      expect(task?.priority).toBe('high')
    },
    TIMEOUT,
  )

  it(
    'asks before it deletes, and deletes nothing until the person answers',
    async () => {
      const task = services.createTask(database, person.id, { title: 'Water the plants' })
      const history = [userMessage('Delete the task "Water the plants".')]
      const chunks = await readChunks(await post(app(), history, { user: person.id, today: TODAY }))

      const assistant = await assistantMessage(chunks)
      expect(chunksOfType(chunks, 'tool-approval-request')).toHaveLength(1)
      expect(chunkTypes(chunks)).not.toContain('tool-output-available')
      expect(assistant.parts.some((part) => part.type === 'tool-deleteTask')).toBe(true)
      expect(services.getTask(database, person.id, task.id).title).toBe('Water the plants')
    },
    TIMEOUT,
  )
})
