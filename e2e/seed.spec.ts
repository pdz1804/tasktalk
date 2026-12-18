import { execSync } from 'node:child_process'
import { DEMO_EMAIL, DEMO_PASSWORD } from '../src/server/seed.ts'
import { Api, expect, test } from './support/fixtures.ts'
import { MODEL_SERVER } from './support/servers.ts'
import { rows, sidebar } from './support/ui.ts'

test('the demo account of npm run db:seed shows its made-up projects and tasks', async ({
  page,
  context,
}) => {
  const output = execSync('npm run db:seed', {
    encoding: 'utf8',
    env: { ...process.env, NODE_ENV: 'test', DATABASE_PATH: MODEL_SERVER.database },
  })
  expect(output).toContain(DEMO_EMAIL)

  const api = new Api(context.request, MODEL_SERVER.url)
  await api.signIn(DEMO_EMAIL, DEMO_PASSWORD)
  await page.goto('/inbox')
  await expect(rows(page)).toHaveCount(5)
  await expect(rows(page).filter({ hasText: 'Review weekly priorities' })).toBeVisible()
  for (const name of ['Home', 'Garden club', 'Trip to the coast']) {
    await expect(sidebar(page).getByRole('link', { name: new RegExp(`^${name}\\b`) })).toBeVisible()
  }

  const projects = (await (await api.get('/projects')).json()) as { id: string }[]
  const tasks = await Promise.all(
    projects.map(({ id }) => api.listTasks({ view: 'project', projectId: id, status: 'all' })),
  )
  expect(tasks.flat()).toHaveLength(21)
  expect(tasks.flat().find(({ title }) => title === 'Review weekly priorities')).toMatchObject({
    recurrence: { kind: 'weekly', weekdays: [1] },
    subtaskCount: 1,
    doneSubtaskCount: 0,
  })
})
