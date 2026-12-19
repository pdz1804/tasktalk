import { Hono } from 'hono'
import { bulkTaskInputSchema } from '../../shared/tasks.ts'
import { createSubtaskInputSchema, updateSubtaskInputSchema } from '../../shared/subtasks.ts'
import { exportQuerySchema } from '../../shared/transfer.ts'
import type { AuthEnv } from '../auth/index.ts'
import {
  bulkUpdateTasks,
  createSubtask,
  deleteSubtask,
  listSubtasks,
  updateSubtask,
} from '../services/tasks.ts'
import { exportData, exportTasksCsv, importData } from '../services/transfer.ts'
import type { Database } from '../types.ts'
import { jsonBody, queryInput, readImportJson } from './input.ts'

export function createFlowRoutes(database: Database) {
  return new Hono<AuthEnv>()
    .get('/export', queryInput(exportQuerySchema), (c) => {
      const userId = c.get('userId')
      const format = c.req.valid('query').format
      const headers = new Headers({ 'Cache-Control': 'no-store' })
      if (format === 'csv') {
        headers.set('Content-Type', 'text/csv; charset=utf-8')
        headers.set('Content-Disposition', 'attachment; filename="tasktalk-tasks.csv"')
        return new Response(exportTasksCsv(database, userId), { headers })
      }
      headers.set('Content-Type', 'application/json; charset=utf-8')
      headers.set('Content-Disposition', 'attachment; filename="tasktalk-export.json"')
      return new Response(JSON.stringify(exportData(database, userId)), { headers })
    })
    .post('/import', async (c) => {
      importData(database, c.get('userId'), await readImportJson(c))
      return c.body(null, 204)
    })
    .post('/tasks/bulk', jsonBody(bulkTaskInputSchema), (c) => {
      bulkUpdateTasks(database, c.get('userId'), c.req.valid('json'))
      return c.body(null, 204)
    })
    .get('/tasks/:taskId/subtasks', (c) =>
      c.json(listSubtasks(database, c.get('userId'), c.req.param('taskId'))),
    )
    .post('/tasks/:taskId/subtasks', jsonBody(createSubtaskInputSchema), (c) =>
      c.json(
        createSubtask(database, c.get('userId'), c.req.param('taskId'), c.req.valid('json')),
        201,
      ),
    )
    .patch('/tasks/:taskId/subtasks/:subtaskId', jsonBody(updateSubtaskInputSchema), (c) =>
      c.json(
        updateSubtask(
          database,
          c.get('userId'),
          c.req.param('taskId'),
          c.req.param('subtaskId'),
          c.req.valid('json'),
        ),
      ),
    )
    .delete('/tasks/:taskId/subtasks/:subtaskId', (c) => {
      deleteSubtask(database, c.get('userId'), c.req.param('taskId'), c.req.param('subtaskId'))
      return c.body(null, 204)
    })
}
