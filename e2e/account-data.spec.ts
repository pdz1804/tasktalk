import { readFile } from 'node:fs/promises'
import { addDays } from '../src/shared/dates.ts'
import { limits } from '../src/shared/limits.ts'
import { CLIENT_DEADLINE_MS } from '../src/web/lib/api.ts'
import {
  Api,
  expect,
  PASSWORD,
  signInNewAccount,
  test,
  today,
  watchForErrors,
} from './support/fixtures.ts'
import { checkbox, choose, entry, main, row, rows, sidebar } from './support/ui.ts'

function dateIn(timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}

test('J19 two sessions, password change, revoke, delete account and isolation', async ({
  page,
  account,
  browser,
  baseURL,
}) => {
  const newPassword = 'changed-made-up-pass-5678'
  const project = await account.api.addProject('Private allotment')
  const task = await account.api.addTask({
    title: 'A private task',
    projectId: project.id,
    dueDate: today(),
    labels: ['a-private'],
  })

  const second = await browser.newContext({ baseURL: baseURL! })
  const secondPage = await second.newPage()
  const secondErrors = watchForErrors(secondPage)
  const secondApi = new Api(second.request, account.api.origin)
  await secondApi.signIn(account.email)
  await secondPage.goto('/inbox')
  await expect(main(secondPage).getByRole('heading', { name: 'Inbox', level: 1 })).toBeVisible()

  await test.step('a second account never sees the first one’s data', async () => {
    const other = await browser.newContext({ baseURL: baseURL! })
    const otherPage = await other.newPage()
    const otherErrors = watchForErrors(otherPage)
    const b = await signInNewAccount(other)

    await otherPage.goto('/inbox')
    await expect(
      main(otherPage).getByRole('heading', { name: 'Your Inbox is empty' }),
    ).toBeVisible()
    await expect(otherPage.locator('body')).not.toContainText('A private task')
    await expect(otherPage.locator('body')).not.toContainText('Private allotment')
    await expect(sidebar(otherPage)).not.toContainText('a-private')
    await otherPage.goto(`/projects/${project.id}`)
    await expect(main(otherPage).getByRole('heading', { name: 'Project not found' })).toBeVisible()
    const labels = (await (await account.api.get('/labels')).json()) as { id: string }[]
    await otherPage.goto(`/labels/${labels[0]!.id}`)
    await expect(main(otherPage).getByRole('heading', { name: 'Label not found' })).toBeVisible()

    expect((await b.api.get(`/tasks/${task.id}`)).status()).toBe(404)
    const exported = (await (await b.api.get('/export?format=json')).json()) as {
      projects: { isInbox: boolean }[]
      labels: unknown[]
      tasks: unknown[]
    }
    expect(exported.tasks).toEqual([])
    expect(exported.labels).toEqual([])
    expect(exported.projects.filter((item) => item.isInbox)).toHaveLength(1)

    const theirProject = await b.api.addProject('Their allotment')
    const theirTask = await b.api.addTask({
      title: 'Their private task',
      projectId: theirProject.id,
      dueDate: today(),
      labels: ['b-private'],
    })
    const theirLabels = (await (await b.api.get('/labels')).json()) as {
      id: string
      name: string
    }[]

    expect((await account.api.get(`/tasks/${theirTask.id}`)).status()).toBe(404)
    const mine = (await (await account.api.get('/export?format=json')).json()) as {
      projects: { name: string }[]
      labels: { name: string }[]
      tasks: { title: string }[]
    }
    expect(mine.tasks.map((item) => item.title)).not.toContain('Their private task')
    expect(mine.projects.map((item) => item.name)).not.toContain('Their allotment')
    expect(mine.labels.map((item) => item.name)).not.toContain('b-private')
    await page.goto('/today')
    await expect(row(page, 'A private task')).toBeVisible()
    await expect(page.locator('body')).not.toContainText('Their private task')
    await expect(sidebar(page)).not.toContainText('Their allotment')
    await expect(sidebar(page)).not.toContainText('b-private')
    await page.goto(`/projects/${theirProject.id}`)
    await expect(main(page).getByRole('heading', { name: 'Project not found' })).toBeVisible()
    const theirLabel = theirLabels.find((item) => item.name === 'b-private')
    expect(theirLabel).toBeTruthy()
    await page.goto(`/labels/${theirLabel!.id}`)
    await expect(main(page).getByRole('heading', { name: 'Label not found' })).toBeVisible()

    expect(otherErrors).toEqual([])
    await other.close()
  })

  await page.goto('/settings')
  const passwordSection = page.getByRole('region', { name: 'Change password' })
  const sessions = page.getByRole('region', { name: 'Sessions' })
  await test.step('a wrong current password keeps the sessions', async () => {
    await passwordSection.getByLabel('Current password').fill('wrong-made-up-pass-0000')
    await passwordSection.getByLabel('New password').fill(newPassword)
    await passwordSection.getByRole('button', { name: 'Change password' }).click()
    await expect(passwordSection.getByRole('alert')).toHaveText('Incorrect password.')
    await expect(page).toHaveURL('/settings')
    await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible()
    await expect(sessions.getByRole('listitem')).toHaveCount(2)
    await secondPage.reload()
    await expect(secondPage).toHaveURL('/inbox')
    await expect(main(secondPage).getByRole('heading', { name: 'Inbox', level: 1 })).toBeVisible()
  })

  await passwordSection.getByLabel('Current password').fill(PASSWORD)
  await passwordSection.getByLabel('New password').fill(newPassword)
  await passwordSection.getByRole('button', { name: 'Change password' }).click()
  await expect(passwordSection.getByRole('status')).toHaveText(
    'Password changed. Your other sessions have been signed out.',
  )
  await expect(sessions.getByRole('listitem')).toHaveCount(1)

  await secondPage.reload()
  await expect(secondPage).toHaveURL('/sign-in')
  await expect(secondPage.getByRole('heading', { name: 'Sign in' })).toBeVisible()

  await secondPage.getByLabel('Email').fill(account.email)
  await secondPage.getByLabel('Password').fill(newPassword)
  await secondPage.getByRole('button', { name: 'Sign in' }).click()
  await expect(secondPage).toHaveURL('/inbox')

  await page.reload()
  const sessionsAfter = page.getByRole('region', { name: 'Sessions' })
  await expect(sessionsAfter.getByRole('listitem')).toHaveCount(2)
  await expect(sessionsAfter).toContainText('Current session')
  await sessionsAfter.getByRole('button', { name: /^Revoke session created/ }).click()
  await expect(sessionsAfter.getByRole('status')).toHaveText('Session revoked.')
  await expect(sessionsAfter.getByRole('listitem')).toHaveCount(1)

  await secondPage.reload()
  await expect(secondPage).toHaveURL('/sign-in')

  const deleteSection = page.getByRole('region', { name: 'Delete account' })
  await deleteSection.getByLabel('Email').fill(account.email)
  await deleteSection.getByLabel('Current password').fill(newPassword)
  await deleteSection.getByRole('button', { name: 'Delete account' }).click()
  await expect(page).toHaveURL('/sign-in')
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()

  await page.getByLabel('Email').fill(account.email)
  await page.getByLabel('Password').fill(newPassword)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toContainText('Incorrect email or password.')

  expect(secondErrors).toEqual([])
  await second.close()
})

test('J20 export and mapped import', async ({ page, context, browser, baseURL }) => {
  const { api } = await signInNewAccount(context)
  const project = await api.addProject('Allotment')
  const task = await api.addTask({
    title: 'Order seeds',
    projectId: project.id,
    dueDate: today(),
    priority: 'high',
    notes: 'From the seed catalogue.',
    labels: ['garden', 'spring'],
  })
  await api.post(`/tasks/${task.id}/subtasks`, { title: 'Pick varieties' })
  await api.addTask({ title: 'Pay the water bill', dueDate: today(), labels: ['garden'] })

  await page.goto('/settings')
  const dataSection = page.getByRole('region', { name: 'Data' })
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dataSection.getByRole('button', { name: 'Export JSON' }).click(),
  ])
  expect(download.suggestedFilename()).toBe('tasktalk-export.json')
  const savedPath = await download.path()
  if (!savedPath) throw new Error('the export was not saved')
  const exportedText = await readFile(savedPath, 'utf8')
  const exported = JSON.parse(exportedText) as {
    formatVersion: number
    projects: { name: string }[]
    labels: { name: string }[]
    tasks: { title: string }[]
  }
  expect(exported.formatVersion).toBe(1)
  expect(exported.tasks.map((item) => item.title)).toEqual(
    expect.arrayContaining(['Order seeds', 'Pay the water bill']),
  )
  expect(exported.labels.map((item) => item.name)).toEqual(
    expect.arrayContaining(['garden', 'spring']),
  )

  const fresh = await browser.newContext({ baseURL: baseURL! })
  const freshPage = await fresh.newPage()
  const freshErrors = watchForErrors(freshPage)
  const b = await signInNewAccount(fresh)
  await freshPage.goto('/settings')
  const freshData = freshPage.getByRole('region', { name: 'Data' })
  const fileInput = freshData.getByLabel('Import file')
  await fileInput.setInputFiles({
    name: 'tasktalk-export.json',
    mimeType: 'application/json',
    buffer: Buffer.from(exportedText),
  })
  await expect(freshData.getByText('Selected: tasktalk-export.json')).toBeVisible()
  await freshData.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(freshData.getByText('Import complete.')).toBeVisible()

  await freshPage.goto('/inbox')
  await expect(row(freshPage, 'Pay the water bill')).toContainText('garden')
  await expect(entry(freshPage, 'garden', 2)).toBeVisible()
  await expect(entry(freshPage, 'spring', 1)).toBeVisible()
  await entry(freshPage, 'Allotment', 1).click()
  const seeds = row(freshPage, 'Order seeds')
  await expect(seeds).toContainText('garden')
  await expect(seeds).toContainText('spring')
  await expect(seeds).toContainText('0 of 1 subtasks done')

  const projects = (await (await b.api.get('/projects')).json()) as {
    id: string
    name: string
    isInbox: boolean
  }[]
  expect(projects.filter((item) => item.isInbox)).toHaveLength(1)
  const allotment = projects.find((item) => item.name === 'Allotment')
  expect(allotment).toBeTruthy()
  const imported = await b.api.listTasks({ view: 'project', projectId: allotment!.id })
  expect(imported).toHaveLength(1)
  expect(imported[0]).toMatchObject({
    title: 'Order seeds',
    priority: 'high',
    notes: 'From the seed catalogue.',
    dueDate: today(),
  })
  expect(imported[0]!.id).not.toBe(task.id)
  expect(imported[0]!.labels).toEqual(expect.arrayContaining(['garden', 'spring']))

  const bad = JSON.parse(exportedText) as {
    labels: { name: string }[]
    tasks: { title: string }[]
  }
  bad.tasks[0]!.title = ''
  bad.labels[0]!.name = ''
  await freshPage.goto('/settings')
  const badData = freshPage.getByRole('region', { name: 'Data' })
  const badInput = badData.getByLabel('Import file')
  await badInput.setInputFiles({
    name: 'bad.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(bad)),
  })
  await expect(badData.getByText('Selected: bad.json')).toBeVisible()
  await badData.getByRole('button', { name: 'Import', exact: true }).click()
  const alert = badData.getByRole('alert')
  await expect(alert).toContainText('The import file is not valid.')
  const errorList = alert.getByRole('list', { name: 'Import errors' })
  await expect(
    errorList.getByRole('listitem').filter({ hasText: 'tasks row 1 (title)' }),
  ).toBeVisible()
  await expect(
    errorList.getByRole('listitem').filter({ hasText: 'labels row 1 (name)' }),
  ).toBeVisible()
  const after = (await (await b.api.get('/export?format=json')).json()) as { tasks: unknown[] }
  expect(after.tasks).toHaveLength(2)

  await badData.getByLabel('Import file').setInputFiles({
    name: 'oversized.json',
    mimeType: 'application/json',
    buffer: Buffer.alloc(limits.importBytes + 1, 0x20),
  })
  await expect(badData.getByText('Selected: oversized.json')).toBeVisible()
  const oversizedAlert = badData.getByRole('alert')
  await expect(oversizedAlert).toContainText('is over the 1 MiB')
  await expect(oversizedAlert).toContainText('limit for one import')
  await expect(badData.getByRole('button', { name: 'Import', exact: true })).toBeDisabled()
  const unchanged = (await (await b.api.get('/export?format=json')).json()) as {
    tasks: unknown[]
  }
  expect(unchanged.tasks).toHaveLength(2)

  expect(freshErrors).toEqual([])
  await fresh.close()
})

test('J21 local-day progress and timeout recovery', async ({ browser, baseURL }) => {
  const utcToday = new Date().toISOString().slice(0, 10)
  const timeZone = ['Pacific/Kiritimati', 'Pacific/Pago_Pago'].find(
    (zone) => dateIn(zone) !== utcToday,
  )
  expect(timeZone, 'a time zone whose local date differs from UTC').toBeTruthy()
  const localToday = dateIn(timeZone!)
  const localTomorrow = addDays(localToday, 1)

  const context = await browser.newContext({ baseURL: baseURL!, timezoneId: timeZone! })
  const page = await context.newPage()
  const errors = watchForErrors(page)
  const { api } = await signInNewAccount(context)

  await test.step('the progress badge counts today in the browser local day', async () => {
    // No due date: it counts in doneToday only when the completion instant falls on the local day.
    await api.addTask({ title: 'Finished today task' })
    await api.addTask({ title: 'Open today task', dueDate: localToday })
    await api.addTask({ title: 'Overdue task', dueDate: addDays(localToday, -1) })
    await api.addTask({ title: 'Tomorrow task', dueDate: localTomorrow })

    await page.goto('/inbox')
    await checkbox(page, 'Complete', 'Finished today task').click()
    await expect(row(page, 'Finished today task')).toHaveCount(0)

    await page.goto('/today')
    await expect(rows(page)).toHaveCount(2)
    await expect(row(page, 'Open today task')).toBeVisible()
    await expect(row(page, 'Overdue task')).toBeVisible()
    const progress = main(page).getByRole('progressbar', { name: 'Today progress' })
    await expect(progress).toHaveAttribute('aria-valuetext', '1 of 3')
    await expect(progress).toHaveAttribute('aria-valuenow', '1')
    await page.reload()
    await expect(main(page).getByRole('progressbar', { name: 'Today progress' })).toHaveAttribute(
      'aria-valuetext',
      '1 of 3',
    )
  })

  await test.step('a timed-out write keeps values and Try again checks the server first', async () => {
    await page.goto('/inbox')
    const posts: string[] = []
    const checks: string[] = []
    page.on('request', (request) => {
      const url = new URL(request.url())
      if (request.method() === 'POST' && url.pathname === '/api/tasks') {
        posts.push(request.url())
      }
      if (
        request.method() === 'GET' &&
        url.pathname === '/api/tasks' &&
        url.searchParams.get('status') === 'all' &&
        url.searchParams.get('q') === 'Call the plumber'
      ) {
        checks.push(request.url())
      }
    })
    // Holds the one create past the client's deadline, then aborts it so it never lands.
    await page.route(
      (url) => url.pathname === '/api/tasks' && url.search === '',
      async (route) => {
        if (route.request().method() !== 'POST') return route.continue()
        await new Promise((resolve) => setTimeout(resolve, CLIENT_DEADLINE_MS + 1_000))
        await route.abort().catch(() => {})
      },
      { times: 1 },
    )
    const title = main(page).getByLabel('Quick add title')
    const due = main(page).getByLabel('Quick add due date')
    await title.fill('Call the plumber')
    await due.fill(localToday)
    await choose(page, main(page).getByRole('combobox', { name: 'Quick add priority' }), 'High')
    await main(page).getByRole('button', { name: 'Quick add' }).click()

    const unknown = main(page).getByRole('alert').filter({ hasText: 'The outcome is unknown' })
    await expect(unknown).toBeVisible({ timeout: CLIENT_DEADLINE_MS + 10_000 })
    await expect(title).toHaveValue('Call the plumber')
    await expect(due).toHaveValue(localToday)
    await expect(main(page).getByRole('combobox', { name: 'Quick add priority' })).toHaveText(
      'High',
    )
    await expect(main(page).getByRole('button', { name: 'Resubmit' })).toHaveCount(0)
    expect(posts).toHaveLength(1)
    // The read taken before sending to remember matching ids, not yet a recovery check.
    expect(checks).toHaveLength(1)

    const checksBefore = checks.length
    await main(page).getByRole('button', { name: 'Try again' }).click()
    await expect(main(page).getByRole('alert')).toHaveText('The change was not saved.')
    expect(posts).toHaveLength(1)
    expect(checks).toHaveLength(checksBefore + 1)

    await main(page).getByRole('button', { name: 'Resubmit' }).click()
    await expect(row(page, 'Call the plumber')).toBeVisible()
    await expect(
      main(page).getByRole('status').filter({ hasText: 'The task was added.' }),
    ).toBeVisible()
    expect(posts).toHaveLength(2)
  })

  expect(errors).toEqual([])
  await context.close()
})
