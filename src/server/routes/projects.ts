import { Hono } from 'hono'
import { createProjectInputSchema, renameProjectInputSchema } from '../../shared/projects.ts'
import type { AuthEnv } from '../auth/index.ts'
import { createProject, deleteProject, listProjects, renameProject } from '../services/projects.ts'
import type { Database } from '../types.ts'
import { jsonBody } from './input.ts'

export function createProjectRoutes(database: Database) {
  return new Hono<AuthEnv>()
    .get('/', (c) => c.json(listProjects(database, c.get('userId'))))
    .post('/', jsonBody(createProjectInputSchema), (c) =>
      c.json(createProject(database, c.get('userId'), c.req.valid('json')), 201),
    )
    .patch('/:id', jsonBody(renameProjectInputSchema), (c) =>
      c.json(renameProject(database, c.get('userId'), c.req.param('id'), c.req.valid('json'))),
    )
    .delete('/:id', (c) => {
      deleteProject(database, c.get('userId'), c.req.param('id'))
      return c.body(null, 204)
    })
}
