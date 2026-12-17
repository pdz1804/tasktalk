import { expect, test } from './support/fixtures.ts'
import { answered, chat, main, messageBox, row, rows, say, sidebar } from './support/ui.ts'

const MARKUP = '<img src=x onerror=alert(1)>'

test('a title that looks like a script is shown as text everywhere', async ({ page, account }) => {
  const ran: string[] = []
  page.on('dialog', (dialog) => {
    ran.push(dialog.message())
    void dialog.dismiss()
  })
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/x')) ran.push(request.url())
  })
  const task = await account.api.addTask({ title: MARKUP })
  expect(task.title).toBe(MARKUP)
  const nothingRan = async (where: string) => {
    await expect(page.locator('img'), where).toHaveCount(0)
    expect(ran, where).toEqual([])
  }

  await page.goto('/inbox')
  await expect(row(page, MARKUP)).toBeVisible()
  await nothingRan('row')

  await main(page)
    .getByRole('button', { name: `Edit details of ${MARKUP}` })
    .click()
  const dialog = page.getByRole('dialog', { name: 'Edit task' })
  await expect(dialog.getByLabel('Title')).toHaveValue(MARKUP)
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByRole('dialog', { name: `Delete "${MARKUP}"?` })).toBeVisible()
  await nothingRan('dialogs')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await say(page, 'delete')
  const question = chat(page).getByRole('group', { name: `Delete '${MARKUP}'?` })
  await expect(question).toContainText(MARKUP)
  await nothingRan('chat question')
  await question.getByRole('button', { name: 'Delete' }).click()
  await expect(chat(page).getByRole('list', { name: 'Conversation' })).toContainText(
    `Deleted '${MARKUP}'`,
  )
  await answered(page)
  await nothingRan('chat receipt')
})

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`deleting the open project asks nothing more about it (motion: ${motion})`, async ({
    page,
    account,
  }) => {
    await page.emulateMedia({ reducedMotion: motion })
    const project = await account.api.addProject('Allotment')
    await account.api.addTask({ title: 'Order seeds', projectId: project.id })
    // The shared check for script errors lets refused requests pass, so they are watched here.
    const asked: string[] = []
    const refused: string[] = []
    let waiting = 0
    page.on('request', (request) => {
      waiting++
      asked.push(`${request.method()} ${request.url()}`)
    })
    page.on('requestfinished', () => waiting--)
    page.on('requestfailed', () => waiting--)
    page.on('response', (response) => {
      if (response.status() >= 400) refused.push(`${response.status()} ${response.url()}`)
    })
    page.on('console', (message) => {
      if (message.type() === 'error') refused.push(message.text())
    })

    await page.goto(`/projects/${project.id}`)
    await expect(rows(page)).toHaveCount(1)
    // The watch sees what the page asks about the project, so its silence later means something.
    expect(asked.filter((request) => request.includes(`projectId=${project.id}`))).not.toEqual([])

    await sidebar(page).getByRole('button', { name: 'Actions for project Allotment' }).click()
    await page.getByRole('menuitem', { name: 'Delete' }).click()
    const question = page.getByRole('dialog', { name: 'Delete "Allotment"?' })
    await expect(question).toBeVisible()
    asked.length = 0
    await question.getByRole('button', { name: 'Delete project' }).click()

    await expect(main(page).getByRole('heading', { name: 'Inbox', level: 1 })).toBeFocused()
    await expect(page).toHaveURL('/inbox')
    await expect(sidebar(page).getByRole('link', { name: /^Allotment/ })).toHaveCount(0)
    await expect(row(page, 'Order seeds')).toBeVisible()
    await expect.poll(() => waiting).toBe(0)
    expect(asked.filter((request) => request.includes(project.id))).toEqual([
      expect.stringMatching(/^DELETE /),
    ])
    expect(refused).toEqual([])
  })
}

test('a starter suggestion fills the message box and sends nothing', async ({ page, account }) => {
  const sent: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST') sent.push(new URL(request.url()).pathname)
  })
  await page.goto('/inbox')
  await expect(page.getByRole('button', { name: account.email })).toBeVisible()

  for (const suggestion of [
    'Add "Water the plants" for Friday',
    'What is due this week?',
    'Mark "Buy milk" as done',
  ]) {
    await chat(page).getByRole('button', { name: suggestion, exact: true }).click()
    await expect(messageBox(page)).toHaveValue(suggestion)
    await expect(messageBox(page)).toBeFocused()
  }
  await expect(chat(page).getByRole('list', { name: 'Conversation' })).toHaveCount(0)
  expect(sent).toEqual([])

  // Sending it is the person's own step, and the watch sees it.
  await page.keyboard.press('Enter')
  await answered(page)
  expect(sent).toEqual(['/api/chat'])
})
