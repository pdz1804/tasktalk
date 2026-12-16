import { Hono } from 'hono'
import {
  createTaskInputSchema,
  listTasksQuerySchema,
  taskCountsQuerySchema,
  updateTaskInputSchema,
} from '../../shared/tasks.ts'
import type { AuthEnv } from '../auth/index.ts'
import {
  completeTask,
  createTask,
  deleteTask,
  getTask,
  listTasks,
  reopenTask,
  taskCounts,
  updateTask,
} from '../services/tasks.ts'
import type { Database } from '../types.ts'
import { jsonBody, queryInput } from './input.ts'

export function createTaskRoutes(database: Database) {
  return (
    new Hono<AuthEnv>()
      .get('/', queryInput(listTasksQuerySchema), (c) =>
        c.json(listTasks(database, c.get('userId'), c.req.valid('query'))),
      )
      // Before `/:id`, which would otherwise read "counts" as a task id.
      .get('/counts', queryInput(taskCountsQuerySchema), (c) =>
        c.json(taskCounts(database, c.get('userId'), c.req.valid('query'))),
      )
      .post('/', jsonBody(createTaskInputSchema), (c) =>
        c.json(createTask(database, c.get('userId'), c.req.valid('json')), 201),
      )
      .get('/:id', (c) => c.json(getTask(database, c.get('userId'), c.req.param('id'))))
      .patch('/:id', jsonBody(updateTaskInputSchema), (c) =>
        c.json(updateTask(database, c.get('userId'), c.req.param('id'), c.req.valid('json'))),
      )
      .post('/:id/complete', (c) =>
        c.json(completeTask(database, c.get('userId'), c.req.param('id'))),
      )
      .post('/:id/reopen', (c) => c.json(reopenTask(database, c.get('userId'), c.req.param('id'))))
      .delete('/:id', (c) => {
        deleteTask(database, c.get('userId'), c.req.param('id'))
        return c.body(null, 204)
      })
  )
}
