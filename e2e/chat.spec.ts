import type { Page } from '@playwright/test'

const MODEL_ERROR_TEXT = 'The assistant could not answer. Try again.'
import { expect, test } from './support/fixtures.ts'
import { answered, chat, main, row, say } from './support/ui.ts'

const conversation = (page: Page) => chat(page).getByRole('list', { name: 'Conversation' })
const receipt = (page: Page, text: string | RegExp) =>
  conversation(page).getByRole('button', { name: text })

test('the assistant adds two tasks and completes one, and the list follows', async ({
  page,
  account,
}) => {
  await page.goto('/inbox')
  await expect(main(page).getByRole('heading', { name: 'Your Inbox is empty' })).toBeVisible()
  // Lost by a reload, so it shows that the list updated without one.
  await page.evaluate(() => document.body.setAttribute('data-same-page', 'yes'))

  const reply = page.waitForResponse('**/api/chat')
  await say(page, 'create-two-complete-one', undefined, 'add two tasks, then mark the first done')
  expect((await reply).headers()['content-type']).toContain('text/event-stream')
  await answered(page)
  await expect(conversation(page)).toContainText("Done. I added 2 tasks and completed 'Buy milk'.")
  await expect(receipt(page, /^Created 'Buy milk'/)).toBeVisible()
  await expect(receipt(page, /^Created 'Call the dentist' - High$/)).toBeVisible()
  await expect(receipt(page, /^Completed 'Buy milk'/)).toBeVisible()

  await expect(row(page, 'Call the dentist')).toBeVisible()
  await expect(row(page, 'Buy milk')).toHaveCount(0)
  await expect(page.locator('body')).toHaveAttribute('data-same-page', 'yes')
  const stored = await account.api.listTasks({ view: 'inbox', status: 'all' })
  expect(stored.map((task) => `${task.title}: ${task.status}`).sort()).toEqual([
    'Buy milk: done',
    'Call the dentist: open',
  ])

  // The flash from the receipt's arrival lasts two seconds; wait for it to end before asking again.
  await expect(row(page, 'Call the dentist')).not.toHaveAttribute('data-highlighted')
  await receipt(page, /^Created 'Call the dentist'/).click()
  await expect(row(page, 'Call the dentist')).toHaveAttribute('data-highlighted', 'true')
})

test('a delete waits for the answer: Keep deletes nothing, Delete does', async ({
  page,
  account,
}) => {
  await account.api.addTask({ title: 'Return the books' })
  await page.goto('/inbox')

  await say(page, 'delete')
  const question = chat(page).getByRole('group', { name: "Delete 'Return the books'?" })
  await expect(question).toBeVisible()
  expect(await account.api.listTasks()).toHaveLength(1)
  await question.getByRole('button', { name: 'Keep' }).click()
  await expect(conversation(page)).toContainText('Kept it. Nothing was deleted.')
  await expect(conversation(page)).toContainText("Kept 'Return the books'")
  await answered(page)
  await expect(row(page, 'Return the books')).toBeVisible()
  expect(await account.api.listTasks()).toHaveLength(1)

  await say(page, 'delete')
  await question.getByRole('button', { name: 'Delete' }).click()
  await expect(conversation(page)).toContainText('Deleted it.')
  await expect(conversation(page)).toContainText("Deleted 'Return the books'")
  await expect(row(page, 'Return the books')).toHaveCount(0)
  expect(await account.api.listTasks()).toHaveLength(0)
})

test('a model error offers Try again, keeps earlier changes and the next message works', async ({
  page,
  account,
}) => {
  await page.goto('/inbox')
  await say(page, 'create-two-complete-one')
  await answered(page)
  await expect(row(page, 'Call the dentist')).toBeVisible()

  console.log('expected, a test causes this on purpose: the server logs two MODEL_ERROR lines')
  const problem = chat(page).getByRole('alert')
  await say(page, 'model-error')
  await expect(problem).toContainText(MODEL_ERROR_TEXT)
  const retried = page.waitForResponse('**/api/chat')
  await problem.getByRole('button', { name: 'Try again' }).click()
  await retried
  await expect(problem).toContainText(MODEL_ERROR_TEXT)
  await expect(row(page, 'Call the dentist')).toBeVisible()
  await expect(receipt(page, /^Created 'Call the dentist'/)).toBeVisible()
  expect(await account.api.listTasks({ view: 'inbox', status: 'all' })).toHaveLength(2)

  await say(page, 'greeting')
  await expect(conversation(page)).toContainText('Hello! I can add, change, list and delete')
  await expect(problem).toHaveCount(0)
})
