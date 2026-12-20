import { expect, signInNewAccount, test, today, watchForErrors } from './support/fixtures.ts'
import { answered, chat, main, row, rows, say, sidebar } from './support/ui.ts'

test('one person never sees or changes the tasks of another', async ({
  page,
  account: a,
  browser,
  baseURL,
}) => {
  const project = await a.api.addProject('Secret garden')
  const task = await a.api.addTask({
    title: 'Plant the private rose',
    projectId: project.id,
    labels: ['private'],
    dueDate: today(),
    recurrence: { kind: 'daily' },
  })
  await a.api.post(`/tasks/${task.id}/subtasks`, { title: 'Water the rose' })

  // One in the Inbox and one still to come, so those views have something of A's to leak.
  await a.api.addTask({ title: 'Hidden private note' })
  await a.api.addTask({ title: 'Later private job', dueDate: '2099-01-01' })

  const other = await browser.newContext({ baseURL: baseURL! })
  const b = await signInNewAccount(other)
  const theirs = await other.newPage()
  const errors = watchForErrors(theirs)
  const own = await b.api.addTask({ title: 'My own chore', dueDate: today() })

  for (const path of ['/inbox', '/today']) {
    await theirs.goto(path)
    await expect(rows(theirs)).toHaveCount(1)
    await expect(theirs.locator('body')).not.toContainText('private')
    await expect(sidebar(theirs)).not.toContainText('Secret garden')
  }
  await theirs.goto('/upcoming')
  await expect(main(theirs).getByRole('heading', { name: 'Nothing coming up' })).toBeVisible()
  await theirs.goto(`/projects/${project.id}`)
  await expect(main(theirs).getByRole('heading', { name: 'Project not found' })).toBeVisible()
  const labels = (await (await a.api.get('/labels')).json()) as { id: string }[]
  await theirs.goto(`/labels/${labels[0]!.id}`)
  await expect(main(theirs).getByRole('heading', { name: 'Label not found' })).toBeVisible()
  await theirs.goto('/inbox')
  await main(theirs).getByRole('searchbox').fill('rose')
  await expect(main(theirs).getByRole('heading', { name: 'No tasks match' })).toBeVisible()

  await say(theirs, 'foreign-update', task.id, 'rename it')
  await answered(theirs)
  await expect(chat(theirs)).toContainText('I could not find that task.')
  await say(theirs, 'foreign-list', undefined, 'find Plant the private rose')
  await answered(theirs)
  await expect(chat(theirs).getByRole('list', { name: 'Conversation' })).toContainText(
    "You have 1 task: 'My own chore'.",
  )

  expect((await b.api.get(`/tasks/${task.id}`)).status()).toBe(404)
  expect((await a.api.get(`/tasks/${own.id}`)).status()).toBe(404)
  expect(await a.api.listTasks({ view: 'today' })).toMatchObject([
    { id: task.id, title: 'Plant the private rose', status: 'open' },
  ])

  await page.goto('/today')
  await expect(rows(page)).toHaveCount(1)
  await expect(page.locator('body')).not.toContainText('My own chore')
  const rose = row(page, 'Plant the private rose')
  await expect(rose).toContainText('0 of 1 subtasks done')
  await expect(rose).toContainText('Repeats')

  await page.reload()
  const reloaded = row(page, 'Plant the private rose')
  await expect(reloaded).toContainText('0 of 1 subtasks done')
  await expect(reloaded).toContainText('Repeats')
  await main(page).getByRole('button', { name: 'Edit details of Plant the private rose' }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit task' })
  await expect(dialog.getByText('Water the rose')).toBeVisible()
  await expect(dialog.getByRole('combobox', { name: 'Repeat' })).toHaveText('Daily')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  expect(errors).toEqual([])
  await other.close()
})
