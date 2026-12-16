import { Hono } from 'hono'
import type { AuthEnv } from '../auth/index.ts'
import { deleteLabel, listLabels } from '../services/labels.ts'
import type { Database } from '../types.ts'

// A label is made by naming it on a task, so there is no route that creates one.
export function createLabelRoutes(database: Database) {
  return new Hono<AuthEnv>()
    .get('/', (c) => c.json(listLabels(database, c.get('userId'))))
    .delete('/:id', (c) => {
      deleteLabel(database, c.get('userId'), c.req.param('id'))
      return c.body(null, 204)
    })
}
